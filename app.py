import os
import shutil
import platform
import posixpath
import tarfile
import concurrent.futures
import io
import json
import hashlib
import re
import sqlite3
import threading
import time
import urllib.request
import urllib.error
from urllib.parse import urlsplit
import requests
import chess
import chess.pgn
from flask import Flask, request, jsonify
from flask_cors import CORS
from werkzeug.exceptions import HTTPException
from stockfish import Stockfish
from google import genai
from google.genai import types
from dotenv import load_dotenv

load_dotenv()

LLM_PROVIDER = os.environ.get('LLM_PROVIDER', 'auto').strip().lower()
_default_ollama_url = 'http://localhost:11434/api/chat'
_configured_ollama_url = (
    os.environ.get('OLLAMA_URL', _default_ollama_url).strip()
    or _default_ollama_url
)
_ollama_url_parts = urlsplit(_configured_ollama_url)
_ollama_path = _ollama_url_parts.path.rstrip('/')
if not _ollama_path.endswith('/api/chat'):
    _ollama_path = f'{_ollama_path}/api/chat' if _ollama_path else '/api/chat'
OLLAMA_URL = _ollama_url_parts._replace(path=_ollama_path).geturl()
_ollama_base_path = _ollama_path[:-len('/api/chat')].rstrip('/')
OLLAMA_BASE_URL = _ollama_url_parts._replace(
    path=_ollama_base_path,
    query='',
    fragment='',
).geturl().rstrip('/')
OLLAMA_TAGS_URL = f'{OLLAMA_BASE_URL}/api/tags'
OLLAMA_MODEL = os.environ.get('OLLAMA_MODEL', 'chess-coach').strip() or 'chess-coach'
GROQ_API_KEY = os.environ.get('GROQ_API_KEY', '').strip()
GROQ_MODEL = os.environ.get('GROQ_MODEL', 'llama-3.1-8b-instant')
GEMINI_API_KEY = os.environ.get('GEMINI_API_KEY', '').strip()
GEMINI_MODEL = os.environ.get('GEMINI_MODEL', 'gemini-3.5-flash-lite')
FRONTEND_URL = os.environ.get('FRONTEND_URL', '').strip()
MAX_COACHING_PGN_LENGTH = 100_000
MAX_COACHING_MOVES = 400
MAX_COACHING_NOTE_LENGTH = 500
COACHING_RATE_LIMIT = 10
COACHING_RATE_WINDOW = 600
_coaching_rate_lock = threading.Lock()
_coaching_rate_hits = {}

app = Flask(__name__)
app.config['MAX_CONTENT_LENGTH'] = 1_000_000
allowed_origins = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    *[origin.strip().rstrip('/') for origin in FRONTEND_URL.split(',') if origin.strip()],
]
CORS(app, resources={r"/*": {"origins": allowed_origins}})


@app.route('/', methods=['GET', 'HEAD'])
def health_check():
    return jsonify({'status': 'ok', 'service': 'checkmate-ai-backend'}), 200


@app.errorhandler(Exception)
def handle_unexpected_exception(error):
    if isinstance(error, HTTPException):
        return jsonify({'error': error.description}), error.code or 500

    app.logger.error('Unhandled application exception: %s', type(error).__name__)
    return jsonify({'error': 'Internal server error'}), 500


# =====================================================================
# SQLITE REVIEW CACHE — Persistent local storage for reviewed games
# =====================================================================
DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'chess_reviews.db')
REVIEW_CACHE_VERSION = 14
MOVE_QUALITY = {
    'BOOK': 'Book',
    'BRILLIANT': 'Brilliant',
    'GREAT': 'Great',
    'BEST': 'Best',
    'EXCELLENT': 'Excellent',
    'GOOD': 'Good',
    'INACCURACY': 'Inaccuracy',
    'MISS': 'Miss',
    'MISTAKE': 'Mistake',
    'BLUNDER': 'Blunder',
}
MOVE_QUALITIES = tuple(MOVE_QUALITY.values())
MOVE_QUALITY_ALIASES = {quality.casefold(): quality for quality in MOVE_QUALITIES}
MOVE_QUALITY_ALIASES.update({
    'book/standard': 'Book',
    'best move': 'Best',
    'great move': 'Great',
    'good move': 'Good',
})

def init_db():
    """Create the reviews cache table if it doesn't exist."""
    conn = sqlite3.connect(DB_PATH)
    conn.execute(
        '''CREATE TABLE IF NOT EXISTS reviews (
            pgn_hash TEXT PRIMARY KEY,
            pgn_text TEXT,
            player_color TEXT,
            review_data TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )'''
    )
    conn.commit()
    conn.close()

init_db()

def get_cached_review(pgn_hash):
    """Retrieve a cached review by PGN hash. Returns parsed JSON or None."""
    try:
        conn = sqlite3.connect(DB_PATH)
        row = conn.execute('SELECT review_data FROM reviews WHERE pgn_hash = ?', (pgn_hash,)).fetchone()
        conn.close()
        if row:
            return json.loads(row[0])
    except Exception as e:
        print(f"Cache read error: {e}")
    return None

def save_review_to_cache(pgn_hash, pgn_text, player_color, response_data):
    """Save a review result into the SQLite cache."""
    try:
        conn = sqlite3.connect(DB_PATH)
        conn.execute(
            'INSERT OR REPLACE INTO reviews (pgn_hash, pgn_text, player_color, review_data) VALUES (?, ?, ?, ?)',
            (pgn_hash, pgn_text, player_color, json.dumps(response_data))
        )
        conn.commit()
        conn.close()
    except Exception as e:
        print(f"Cache write error: {e}")

def ensure_stockfish_linux(base_dir):
    """Auto-downloads Stockfish binary on Linux/Render if missing."""
    if platform.system() != "Linux":
        return None

    bin_dir = os.path.join(base_dir, "bin")
    local_bin = os.path.join(bin_dir, "stockfish")
    if os.path.isfile(local_bin):
        return local_bin

    extracted_dir = os.path.join(bin_dir, "stockfish-ubuntu-x86-64")
    binary_path = os.path.join(extracted_dir, "stockfish-ubuntu-x86-64")
    if os.path.isfile(binary_path):
        os.chmod(binary_path, 0o755)
        return binary_path

    print("Stockfish not found on Linux/Render. Downloading binary automatically...")
    os.makedirs(bin_dir, exist_ok=True)
    tar_path = os.path.join(bin_dir, "stockfish.tar")
    url = "https://github.com/official-stockfish/Stockfish/releases/latest/download/stockfish-ubuntu-x86-64.tar"
    try:
        urllib.request.urlretrieve(url, tar_path)
        with tarfile.open(tar_path, "r:*") as tar:
            binary_member = next(
                (
                    member for member in tar.getmembers()
                    if posixpath.basename(member.name) == "stockfish-ubuntu-x86-64"
                    and member.isfile()
                ),
                None,
            )
            if binary_member is None:
                raise FileNotFoundError("Stockfish binary was not present in the release archive.")

            source = tar.extractfile(binary_member)
            if source is None:
                raise OSError("Stockfish binary could not be read from the release archive.")

            os.makedirs(extracted_dir, exist_ok=True)
            with source, open(binary_path, "wb") as destination:
                shutil.copyfileobj(source, destination)
            os.chmod(binary_path, 0o755)
            return binary_path
    except Exception as e:
        if os.path.exists(binary_path):
            os.remove(binary_path)
        app.logger.error("Stockfish download/extraction failed: %s", type(e).__name__)
    finally:
        if os.path.exists(tar_path):
            os.remove(tar_path)

    return None

def get_stockfish_path():
    """Resolves Stockfish path dynamically across Windows local dev and Render/Linux environments."""
    # 1. Environment variable override
    env_path = os.environ.get("STOCKFISH_PATH")
    if env_path and os.path.exists(env_path):
        return env_path

    # 2. Local bin directory (Render build script download or auto-download)
    try:
        base_dir = os.path.dirname(os.path.abspath(__file__))
    except Exception:
        base_dir = os.path.abspath('.')

    local_bin = os.path.join(base_dir, "bin", "stockfish")
    if os.path.isfile(local_bin):
        return local_bin

    # 3. Known Linux installation paths on Render / Ubuntu
    for linux_path in ["/usr/games/stockfish", "/usr/bin/stockfish", "/usr/local/bin/stockfish"]:
        if os.path.exists(linux_path):
            return linux_path

    # 4. System PATH lookup via shutil.which
    which_path = shutil.which("stockfish")
    if which_path:
        return which_path

    # 5. Local Windows installation paths
    win_paths = [
        r"C:\stockfish\stockfish-windows-x86-64-avx2.exe",
        r"C:\stockfish\stockfish.exe",
        r"C:\Program Files\Stockfish\stockfish.exe",
    ]
    for win_path in win_paths:
        if os.path.exists(win_path):
            return win_path

    # 6. Fallback auto-downloader on Linux
    downloaded = ensure_stockfish_linux(base_dir)
    if downloaded:
        return downloaded

    return "stockfish"

STOCKFISH_PATH = get_stockfish_path()
print(f"STOCKFISH_PATH={STOCKFISH_PATH}", flush=True)

def create_stockfish(depth=18):
    """Creates a Stockfish engine instance optimized for high-performance local desktop execution."""
    params = {
        "Hash": 64,                 # 64MB RAM for fast local desktop transposition caching
        "Threads": 2,              # 2 threads for multi-core desktop execution
        "Minimum Thinking Time": 10
    }
    try:
        sf = Stockfish(path=STOCKFISH_PATH, parameters=params)
    except Exception:
        sf = Stockfish(path=STOCKFISH_PATH)
        try:
            sf.update_engine_parameters(params)
        except Exception:
            pass
    sf.set_depth(depth)
    return sf

def get_white_perspective_eval(board, eval_obj):
    """
    Normalizes Stockfish evaluation (which is relative to side to move)
    into an absolute evaluation relative to WHITE for UI components (EvalBar):
    - Positive = White advantage
    - Negative = Black advantage
    """
    if not eval_obj:
        return {'type': 'cp', 'value': 0}

    eval_type = eval_obj.get('type', 'cp')
    raw_val = eval_obj.get('value', 0)

    is_white_turn = (board.turn == chess.WHITE)
    val = raw_val if is_white_turn else -raw_val

    return {
        'type': eval_type,
        'value': val
    }


def get_san_move(board, uci_move_str):
    """Helper function to cleanly convert a UCI move (e.g. 'e2e4') to SAN (e.g. 'e4')"""
    if not uci_move_str:
        return "N/A"
    try:
        move = chess.Move.from_uci(uci_move_str)
        return board.san(move)
    except Exception:
        return uci_move_str


def count_material(board):
    """Calculates total material value on the board for White and Black."""
    values = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9}
    white_mat = sum(len(board.pieces(p, chess.WHITE)) * v for p, v in values.items())
    black_mat = sum(len(board.pieces(p, chess.BLACK)) * v for p, v in values.items())
    return white_mat, black_mat


def is_piece_sacrificed(board_before, move):
    """
    Chess.com Piece Sacrifice Check:
    A move is a piece sacrifice ONLY if a valuable piece (Knight, Bishop, Rook, Queen)
    is moved to an attacked square or left hanging, WITHOUT capturing a piece of equal/higher value.
    """
    piece = board_before.piece_at(move.from_square)
    if not piece or piece.piece_type == chess.PAWN:
        return False

    captured = board_before.piece_at(move.to_square)
    piece_values = {
        chess.PAWN: 1,
        chess.KNIGHT: 3,
        chess.BISHOP: 3,
        chess.ROOK: 5,
        chess.QUEEN: 9
    }

    piece_val = piece_values.get(piece.piece_type, 0)
    captured_val = piece_values.get(captured.piece_type, 0) if captured else 0

    # If capturing a piece of equal or higher value, it's a trade/gain, NOT a sacrifice
    if captured_val >= piece_val:
        return False

    mover_color = piece.color
    opponent_color = not mover_color

    # Simulate move on copy board
    temp_board = board_before.copy()
    temp_board.push(move)

    is_attacked = temp_board.is_attacked_by(opponent_color, move.to_square)
    is_defended = temp_board.is_attacked_by(mover_color, move.to_square)

    # True sacrifice: Moved to attacked square without equal defense, losing net material value
    if is_attacked and not is_defended:
        return True

    if is_attacked and piece.piece_type in [chess.QUEEN, chess.ROOK]:
        attackers = temp_board.attackers(opponent_color, move.to_square)
        for sq in attackers:
            at_piece = temp_board.piece_at(sq)
            if at_piece and piece_values.get(at_piece.piece_type, 0) < piece_val:
                return True

    return False


# =====================================================================
# FEATURE 1 & 2: NEXT MOVE SUGGESTION (Color & Sequential Move Support)
# =====================================================================
@app.route('/get_suggestion', methods=['POST'])
def get_suggestion():
    """
    Supports:
    1. Color choice ('white' or 'black')
    2. Step-by-step opponent move input via 'opponent_move' or custom 'fen'
    """
    data = request.json or {}
    player_color = data.get('color', 'white').lower()  # 'white' or 'black'
    fen = data.get('fen', chess.STARTING_FEN)
    opponent_move = data.get('opponent_move')  # Optional SAN/UCI string move by opponent

    try:
        board = chess.Board(fen)

        # Apply opponent move if provided sequentially
        if opponent_move:
            try:
                move_obj = chess.Move.from_uci(opponent_move)
            except ValueError:
                move_obj = board.parse_san(opponent_move)

            if move_obj in board.legal_moves:
                board.push(move_obj)
            else:
                return jsonify({'error': f'Illegal opponent move: "{opponent_move}"'}), 400

        sf = create_stockfish(depth=14)
        try:
            sf.set_fen_position(board.fen())
            best_move_uci = sf.get_best_move()

            if not best_move_uci:
                return jsonify({'error': 'No engine move available (Checkmate or Stalemate).'}), 400

            best_move_san = get_san_move(board, best_move_uci)
            eval_raw = sf.get_evaluation()
            eval_data = get_white_perspective_eval(board, eval_raw)

            # Push the AI counter-move if opponent_move was provided so FEN advances for next turn
            if opponent_move:
                counter_move_obj = chess.Move.from_uci(best_move_uci)
                board.push(counter_move_obj)

            return jsonify({
                'current_fen': board.fen(),
                'player_color': player_color,
                'uci_move': best_move_uci,
                'san_move': best_move_san,
                'from_square': best_move_uci[:2],
                'to_square': best_move_uci[2:4],
                'evaluation': eval_data
            })
        finally:
            try:
                sf.send_quit_command()
            except Exception:
                pass
    except Exception as e:
        return jsonify({'error': f'Invalid board or move input: {str(e)}'}), 400


# =====================================================================
# FEATURE 3: PLAY WITH THE MACHINE
# =====================================================================
@app.route('/get_engine_move', methods=['POST'])
def get_engine_move():
    data = request.json or {}
    fen = data.get('fen', chess.STARTING_FEN)

    try:
        board = chess.Board(fen)
        sf = create_stockfish(depth=14)
        try:
            sf.set_fen_position(board.fen())
            best_move_uci = sf.get_best_move()

            if not best_move_uci:
                return jsonify({'error': 'Game over. No legal moves left.'}), 400

            best_move_san = get_san_move(board, best_move_uci)

            return jsonify({
                'move': best_move_uci,
                'san': best_move_san
            })
        finally:
            try:
                sf.send_quit_command()
            except Exception:
                pass
    except Exception as e:
        return jsonify({'error': f'Failed to process engine move: {str(e)}'}), 400


# =====================================================================
# FEATURE 4: PLAY WITH A HUMAN (Local State Validator)
# =====================================================================
@app.route('/validate_human_move', methods=['POST'])
def validate_human_move():
    data = request.json or {}
    fen = data.get('fen', chess.STARTING_FEN)
    move_uci = data.get('move')

    try:
        board = chess.Board(fen)
        move = chess.Move.from_uci(move_uci)

        if move in board.legal_moves:
            san_move = board.san(move)
            board.push(move)

            return jsonify({
                'valid': True,
                'new_fen': board.fen(),
                'san': san_move,
                'is_check': board.is_check(),
                'is_checkmate': board.is_checkmate(),
                'is_draw': board.is_game_over() and not board.is_checkmate()
            })
        else:
            return jsonify({'valid': False, 'error': 'Illegal move.'}), 400
    except Exception as e:
        return jsonify({'error': f'Invalid request: {str(e)}'}), 400


# =====================================================================
# FEATURE 5: FETCH RECENT CHESS.COM GAMES BY USERNAME (At least 10 games + detailed outcome reasons)
# =====================================================================
def fetch_chesscom_json(url):
    req = urllib.request.Request(
        url,
        headers={'User-Agent': 'CheckMateAI/1.0'},
    )
    with urllib.request.urlopen(req) as response:
        status_code = getattr(response, 'status', None)
        if status_code is None:
            status_code = response.getcode()
        if status_code != 200:
            raise urllib.error.HTTPError(
                url,
                status_code,
                'Chess.com API returned an unsuccessful status.',
                getattr(response, 'headers', None),
                None,
            )
        return json.loads(response.read().decode('utf-8'))


@app.route('/fetch_user_games', methods=['POST'])
def fetch_user_games():
    data = request.json or {}
    username = data.get('username', '').strip()

    if not username:
        return jsonify({'error': 'Username is required.'}), 400

    try:
        archives_url = f"https://api.chess.com/pub/player/{username}/games/archives"
        archives_data = fetch_chesscom_json(archives_url)

        archives = archives_data.get('archives', [])
        if not archives:
            return jsonify({'games': []})

        raw_games = []
        # Collect up to 50 recent games across recent monthly archives for pagination
        for archive_url in reversed(archives):
            try:
                month_data = fetch_chesscom_json(archive_url)
                month_games = month_data.get('games', [])
                # Append in reverse order (newest first)
                raw_games.extend(reversed(month_games))
            except Exception:
                continue

            if len(raw_games) >= 50:
                break

        # Process the latest 50 games chronologically so rating changes can be
        # compared with the previous rated game in each time class.
        def game_end_time(game):
            try:
                return int(game.get('end_time') or 0)
            except (TypeError, ValueError):
                return 0

        recent_games = sorted(raw_games[:50], key=game_end_time)

        parsed_games = []
        target_user = username.lower()
        previous_rating_by_time_class = {}

        for g in recent_games:
            white_data = g.get('white', {})
            black_data = g.get('black', {})

            white_user = white_data.get('username', 'White')
            white_rating = white_data.get('rating', '')
            white_res = white_data.get('result', '')

            black_user = black_data.get('username', 'Black')
            black_rating = black_data.get('rating', '')
            black_res = black_data.get('result', '')

            pgn = g.get('pgn', '')
            url = g.get('url', '')
            game_id = url.split('/')[-1] if url else str(hash(pgn))
            raw_time_class = g.get('time_class')
            time_class = raw_time_class if raw_time_class else None
            time_control = g.get('time_control', '')

            user_is_white = (white_user.lower() == target_user)
            rating_diff = None
            time_class_key = str(raw_time_class or '').strip().lower()
            if g.get('rated') is True and time_class_key:
                try:
                    current_user_rating = float(white_rating if user_is_white else black_rating)
                except (TypeError, ValueError):
                    current_user_rating = None

                if current_user_rating is not None:
                    previous_rating = previous_rating_by_time_class.get(time_class_key)
                    if previous_rating is not None:
                        rating_diff = int(current_user_rating - previous_rating)
                    previous_rating_by_time_class[time_class_key] = current_user_rating

            user_res_code = white_res if user_is_white else black_res
            opp_res_code = black_res if user_is_white else white_res
            opp_user = black_user if user_is_white else white_user
            opp_rating = black_rating if user_is_white else white_rating

            # Outcome determination relative to the linked user
            if user_res_code == 'win':
                user_outcome = 'win'
                outcome_icon = '+'
                if opp_res_code == 'checkmated':
                    reason_text = 'Won by Checkmate'
                elif opp_res_code == 'resigned':
                    reason_text = 'Won by Resignation'
                elif opp_res_code == 'timeout':
                    reason_text = 'Won on Time'
                elif opp_res_code == 'abandoned':
                    reason_text = 'Won by Abandonment'
                else:
                    reason_text = 'Won'
            elif user_res_code in ['checkmated', 'resigned', 'timeout', 'abandoned']:
                user_outcome = 'loss'
                outcome_icon = '-'
                if user_res_code == 'checkmated':
                    reason_text = 'Lost by Checkmate'
                elif user_res_code == 'resigned':
                    reason_text = 'Lost by Resignation'
                elif user_res_code == 'timeout':
                    reason_text = 'Lost on Time'
                elif user_res_code == 'abandoned':
                    reason_text = 'Lost by Abandonment'
                else:
                    reason_text = 'Lost'
            else:
                user_outcome = 'draw'
                outcome_icon = '='
                if user_res_code == 'stalemate' or opp_res_code == 'stalemate':
                    reason_text = 'Draw by Stalemate'
                elif user_res_code == 'repetition' or opp_res_code == 'repetition':
                    reason_text = 'Draw by Repetition'
                elif user_res_code == 'agreed' or opp_res_code == 'agreed':
                    reason_text = 'Draw by Agreement'
                elif user_res_code == 'insufficient' or opp_res_code == 'insufficient':
                    reason_text = 'Draw by Insufficient Material'
                elif user_res_code == '50move' or opp_res_code == '50move':
                    reason_text = 'Draw by 50-Move Rule'
                elif user_res_code == 'timevsinsufficient' or opp_res_code == 'timevsinsufficient':
                    reason_text = 'Draw by Time vs Insufficient'
                else:
                    reason_text = 'Draw'

            label = f"{white_user} ({white_rating}) vs {black_user} ({black_rating})"

            parsed_games.append({
                'id': game_id,
                'label': label,
                'pgn': pgn,
                'end_time': g.get('end_time'),
                'white': white_user,
                'white_rating': white_rating,
                'black': black_user,
                'black_rating': black_rating,
                'user_is_white': user_is_white,
                'user_outcome': user_outcome,      # 'win' | 'loss' | 'draw'
                'outcome_icon': outcome_icon,      # '+' | '-' | '='
                'reason_text': reason_text,        # e.g. "Won by Checkmate", "Lost by Resignation"
                'time_class': time_class,          # e.g. "Rapid", "Blitz"
                'time_control': time_control,
                'rated': g.get('rated') if isinstance(g.get('rated'), bool) else None,
                'rating_diff': rating_diff,
            })

        return jsonify({'games': list(reversed(parsed_games))})
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return jsonify({'error': f'Chess.com user "{username}" not found.'}), 404
        return jsonify({'error': f'Chess.com API HTTP error {e.code}'}), 500
    except Exception as e:
        return jsonify({'error': f'Failed to fetch games: {str(e)}'}), 500


@app.route('/review_game', methods=['POST'])
def review_game():
    """Return a cached review, or report a cache miss for client-side analysis."""
    data = request.get_json(silent=True) or {}
    pgn_text = data.get('pgn', '')
    if not isinstance(pgn_text, str) or not pgn_text.strip():
        return jsonify({'error': 'PGN string cannot be empty.'}), 400

    pgn_text = pgn_text.strip()
    if not pgn_text.startswith('['):
        pgn_text = f'[Event "Review"]\n[Result "*"]\n\n{pgn_text}'

    pgn_hash = hashlib.sha256(pgn_text.encode('utf-8')).hexdigest()
    requested_color = str(
        data.get('user_color') or data.get('player_color') or ''
    ).strip().casefold()
    if requested_color not in ('white', 'black'):
        requested_color = ''
    requested_user = str(data.get('username') or '').strip().casefold()
    if requested_user:
        game = chess.pgn.read_game(io.StringIO(pgn_text))
        if game:
            white_player = game.headers.get('White', '').strip().casefold()
            black_player = game.headers.get('Black', '').strip().casefold()
            if requested_user == black_player:
                requested_color = 'black'
            elif requested_user == white_player:
                requested_color = 'white'

    cached = get_cached_review(pgn_hash)
    if (
        cached
        and cached.get('cache_version') == REVIEW_CACHE_VERSION
        and (not requested_color or cached.get('player_color') == requested_color)
    ):
        cached['cached'] = True
        return jsonify(cached)
    return jsonify({'cached': False})


def clean_commentary(raw_text, move_san=None):
    """Keep only a concise coaching explanation, never model reasoning or boilerplate."""
    if not isinstance(raw_text, str):
        return ''

    text = re.sub(r'<think>.*?</think>', '', raw_text, flags=re.IGNORECASE | re.DOTALL)
    text = re.sub(r'```(?:\w+)?|```', '', text)
    text = re.sub(r'<[^>]+>', '', text)
    text = re.sub(
        r'^\s*Move:\s*[^|]+\|\s*Quality:\s*[^|]+\|\s*Facts:\s*[^|]+\s*',
        '',
        text,
        flags=re.IGNORECASE,
    )
    if move_san:
        text = re.sub(
            rf'^\s*(?:\d+\.(?:\.\.)?\s*)?{re.escape(move_san)}(?:\s+(?:is|was))?\s*[:,-]?\s*',
            '',
            text,
            flags=re.IGNORECASE,
        )
    text = re.sub(
        r'^\s*(?:Book|Brilliant|Great|Best|Excellent|Good|Inaccuracy|Miss|Mistake|Blunder)'
        r'(?:\s+move)?\s*[:,-]\s*',
        '',
        text,
        flags=re.IGNORECASE,
    )
    text = re.sub(
        r'^\s*(?:This|That|It)\s+(?:was\s+)?(?:a|an)\s+'
        r'(?:Book|Brilliant|Great|Best|Excellent|Good|Inaccuracy|Miss|Mistake|Blunder)'
        r'\s+move[,;:-]\s*',
        '',
        text,
        flags=re.IGNORECASE,
    )
    text = re.sub(r'\bPlay\s+[^.!?]+\s+instead[.!?]?', '', text, flags=re.IGNORECASE)
    text = re.sub(r'\s+', ' ', text).strip(' \t\r\n"\'`')
    words = text.split()
    if len(words) > 14:
        text = ' '.join(words[:14]).rstrip('.,;:')
        if text and text[-1] not in '.!?':
            text += '.'
    if text:
        return text
    if raw_text.strip():
        return re.sub(
            r'<think>.*?</think>',
            '',
            raw_text,
            flags=re.IGNORECASE | re.DOTALL,
        ).strip()
    return ''


def format_fallback_comment(move):
    """Turn tactical facts into short prose when no provider can comment."""
    quality = str(move.get('quality') or '').strip().casefold()
    tactical_note = move.get('tacticalNote')
    if not isinstance(tactical_note, str) or not tactical_note.strip():
        tactical_note = 'No immediate tactical event'

    facts = [
        fact.strip().rstrip('.')
        for fact in tactical_note.split(';')
        if fact.strip()
    ]
    if not facts or any(fact.casefold() == 'no immediate tactical event' for fact in facts):
        if quality == 'book':
            return 'Standard opening theory.'
        if quality in {'best', 'excellent', 'good'}:
            return 'A solid, accurate continuation that maintains the position.'
        if quality in {'inaccuracy', 'mistake', 'blunder', 'miss'}:
            return 'Loses momentum and allows the opponent better coordination.'
        if quality == 'brilliant':
            return 'A resourceful move creates strong tactical and positional chances.'
        if quality == 'great':
            return 'A precise move improves the position and keeps pressure.'
        return 'Maintains a playable position with useful piece activity.'

    gives_check = any(fact.casefold() == 'check' for fact in facts)
    captured_piece = next(
        (
            match.group(1).lower()
            for fact in facts
            if (match := re.fullmatch(r'captured\s+(pawn|knight|bishop|rook|queen|piece)', fact, re.I))
        ),
        None,
    )
    promotion = next(
        (
            match.group(1).lower()
            for fact in facts
            if (match := re.fullmatch(r'promotes?\s+to\s+(queen|rook|bishop|knight)', fact, re.I))
        ),
        None,
    )
    if gives_check and captured_piece:
        return f'Delivers check while capturing the {captured_piece}.'
    if gives_check:
        return 'Gives check, forcing the opponent to respond carefully.'
    if captured_piece:
        return f'Captures the {captured_piece}, improving the material balance.'
    if promotion:
        return f'Promotes to a {promotion}, increasing pressure on the position.'
    if any('recaptured' in fact.casefold() for fact in facts):
        return 'The capture can be answered, so calculate the exchange carefully.'
    if any('hanging' in fact.casefold() for fact in facts):
        return 'The moved piece is vulnerable and needs adequate protection.'
    if any('castle' in fact.casefold() for fact in facts):
        return 'Castles to improve king safety and connect the rooks.'
    return 'Creates a concrete tactical threat that demands a careful response.'


class CoachingProviderError(Exception):
    """Safe provider error without credentials or raw response content."""


class OllamaConnectionError(CoachingProviderError):
    """The configured Ollama endpoint could not be reached."""


def _post_json(url, payload, headers=None, timeout=90):
    request_headers = {'Content-Type': 'application/json'}
    if headers:
        request_headers.update(headers)
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode('utf-8'),
        headers=request_headers,
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return json.loads(response.read().decode('utf-8'))


def _user_perspective_instruction(user_color):
    normalized_color = user_color if user_color in ('white', 'black') else 'white'
    other_color = 'black' if normalized_color == 'white' else 'white'
    return (
        f"The user is playing as {normalized_color}. Refer to {normalized_color}'s "
        f"moves as 'your' moves and refer to {other_color}'s moves as 'your opponent's' moves."
    )


def _coaching_system_prompt(user_color='white'):
    return (
        'You are a friendly, concise chess coach. Explain the tactical or positional '
        'consequence of the move using the supplied facts. Do not repeat the move or '
        'quality label, do not add a heading, and do not end with a "Play X instead" '
        f'sign-off. {_user_perspective_instruction(user_color)} '
        'Return one clear explanation of 6-14 words only.'
    )


def _redact_provider_secrets(value, max_length=1000):
    text = str(value)
    for secret in (GROQ_API_KEY, GEMINI_API_KEY):
        if secret:
            text = text.replace(secret, '[REDACTED]')
    text = re.sub(r'(?i)(Bearer\s+)[^\s,;"\']+', r'\1[REDACTED]', text)
    return text[:max_length]


def _log_ollama_exception(error, details):
    safe_error = RuntimeError(
        f'{type(error).__name__}: {_redact_provider_secrets(details)}'
    )
    try:
        raise safe_error.with_traceback(error.__traceback__) from None
    except RuntimeError:
        app.logger.exception('Coaching error details:')


def generate_provider_comment(provider, item, user_color='white'):
    """Request one concise move explanation from the configured server-side provider."""
    system_prompt = _coaching_system_prompt(user_color)
    user_message = (
        f"User side: {user_color} | Mover: {item['mover']} | Move: {item['san']} | "
        f"Quality: {item['quality']} | Facts: {item['tacticalNote']}"
    )
    try:
        if provider == 'ollama':
            response = requests.post(
                OLLAMA_URL,
                json={
                    'model': OLLAMA_MODEL,
                    'stream': False,
                    'messages': [
                        {'role': 'system', 'content': system_prompt},
                        {'role': 'user', 'content': user_message},
                    ],
                },
                timeout=(3, 120),
            )
            response.raise_for_status()
            data = response.json()
            raw_text = (data.get('message') or {}).get('content') or data.get('response') or ''
            app.logger.warning(
                'Ollama response data: %s',
                _redact_provider_secrets(json.dumps(data, ensure_ascii=False), max_length=4000),
            )
            app.logger.warning(
                'Ollama extracted raw_text: %s',
                _redact_provider_secrets(raw_text, max_length=4000),
            )
            content = raw_text
        elif provider == 'groq':
            if not GROQ_API_KEY:
                raise CoachingProviderError('Groq is not configured.')
            response = _post_json(
                'https://api.groq.com/openai/v1/chat/completions',
                {
                    'model': GROQ_MODEL,
                    'temperature': 0.3,
                    'max_tokens': 60,
                    'messages': [
                        {'role': 'system', 'content': system_prompt},
                        {'role': 'user', 'content': user_message},
                    ],
                },
                {'Authorization': f'Bearer {GROQ_API_KEY}'},
            )
            content = response['choices'][0]['message']['content']
        elif provider == 'gemini':
            if not GEMINI_API_KEY:
                raise CoachingProviderError('Gemini is not configured.')
            client = genai.Client(api_key=GEMINI_API_KEY)
            response = client.models.generate_content(
                model=GEMINI_MODEL,
                contents=user_message,
                config=types.GenerateContentConfig(
                    system_instruction=system_prompt,
                    temperature=0.3,
                    max_output_tokens=60,
                ),
            )
            content = response.text if response else None
        else:
            raise CoachingProviderError('The configured coaching provider is unsupported.')
    except urllib.error.HTTPError as error:
        try:
            response_body = error.read().decode('utf-8', errors='replace')
        except OSError:
            response_body = '<response body unavailable>'
        if provider == 'ollama':
            _log_ollama_exception(
                error,
                f'HTTP status {error.code}, response: {response_body}',
            )
        else:
            app.logger.error(
                'Coaching provider %s failed: %s, HTTP status %s, response: %s',
                provider,
                type(error).__name__,
                error.code,
                _redact_provider_secrets(response_body),
            )
        raise CoachingProviderError('The coaching provider request failed.') from None
    except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
        reason = getattr(error, 'reason', error)
        if provider == 'ollama':
            _log_ollama_exception(error, f'Connection reason: {reason}')
            raise OllamaConnectionError('Ollama is unreachable.') from None
        app.logger.error(
            'Coaching provider %s connection failed: %s, reason: %s',
            provider,
            type(error).__name__,
            _redact_provider_secrets(reason),
        )
        raise CoachingProviderError('The coaching provider could not be reached.') from None
    except CoachingProviderError:
        raise
    except Exception as error:
        if provider == 'ollama':
            _log_ollama_exception(error, f'Reason: {error}')
            raise CoachingProviderError('The coaching provider request failed.') from None
        app.logger.error(
            'Coaching provider %s failed: %s, reason: %s',
            provider,
            type(error).__name__,
            _redact_provider_secrets(error),
        )
        raise CoachingProviderError('The coaching provider request failed.') from None

    return content.strip() if isinstance(content, str) else ''


def _cloud_coaching_system_prompt(user_color='white'):
    return (
        'You are a concise, friendly chess coach. Turn each move’s facts into natural '
        '8–15 word coaching commentary. Never echo raw semicolon-separated facts or '
        '"No immediate tactical event"; explain them as fluent prose. '
        f'{_user_perspective_instruction(user_color)} '
        'Each move includes its mover color; use it to apply that perspective accurately. '
        'Do not repeat the move or quality label. Return only a JSON array with one object per input, '
        'preserving its integer id and using exactly the keys id and comment. '
        'Examples:\n'
        'Input: {"id": 0, "move": "16. Bxc6+", "quality": "Best", '
        '"facts": "Check; Captured knight"}\n'
        'Output: {"id": 0, "comment": "The bishop captures a knight with check, '
        'forcing the king to respond immediately."}\n'
        'Input: {"id": 1, "move": "17. O-O", "quality": "Good", '
        '"facts": "No immediate tactical event"}\n'
        'Output: {"id": 1, "comment": "Castling improves king safety and helps '
        'connect the rooks for coordinated play."}\n'
        'Input: {"id": 2, "move": "18. Qh5", "quality": "Mistake", '
        '"facts": "The moved piece may be hanging"}\n'
        'Output: {"id": 2, "comment": "The queen becomes vulnerable, giving the '
        'opponent time to improve their coordination."}'
    )


def _is_humanized_comment(comment, item):
    normalized_comment = re.sub(r'\s+', ' ', comment).strip().casefold()
    normalized_note = re.sub(
        r'\s+', ' ', str(item.get('tacticalNote') or '')
    ).strip().casefold()
    return bool(
        normalized_comment
        and ';' not in comment
        and normalized_comment != normalized_note
        and not re.search(r'\bno immediate tactical event\b', normalized_comment)
    )


def generate_cloud_batch_comments(provider, items, user_color='white'):
    """Generate and validate one JSON commentary batch with a cloud provider."""
    move_payload = [
        {
            'id': item['ply'],
            'move': item['moveLabel'],
            'mover': item['mover'],
            'quality': item['quality'],
            'facts': item['tacticalNote'],
        }
        for item in items
    ]
    system_prompt = _cloud_coaching_system_prompt(user_color)
    user_message = (
        f'User side: {user_color}. Refer to that side as "you". Moves: '
        f'{json.dumps(move_payload, ensure_ascii=False)}'
    )

    try:
        if provider == 'groq':
            if not GROQ_API_KEY:
                raise CoachingProviderError('Groq is not configured.')
            response = _post_json(
                'https://api.groq.com/openai/v1/chat/completions',
                {
                    'model': GROQ_MODEL,
                    'temperature': 0.3,
                    'max_tokens': 1800,
                    'messages': [
                        {'role': 'system', 'content': system_prompt},
                        {'role': 'user', 'content': user_message},
                    ],
                },
                {'Authorization': f'Bearer {GROQ_API_KEY}'},
            )
            raw_response = response['choices'][0]['message']['content']
        elif provider == 'gemini':
            if not GEMINI_API_KEY:
                raise CoachingProviderError('Gemini is not configured.')
            client = genai.Client(api_key=GEMINI_API_KEY)
            response = client.models.generate_content(
                model=GEMINI_MODEL,
                contents=user_message,
                config=types.GenerateContentConfig(
                    system_instruction=system_prompt,
                    temperature=0.3,
                    max_output_tokens=1800,
                    response_mime_type='application/json',
                ),
            )
            raw_response = response.text if response else None
        else:
            raise CoachingProviderError('Unsupported cloud coaching provider.')

        if not isinstance(raw_response, str) or not raw_response.strip():
            raise CoachingProviderError('The cloud provider returned empty commentary.')
        parsed_response = json.loads(raw_response)
        if not isinstance(parsed_response, list):
            raise CoachingProviderError('The cloud provider returned invalid batch JSON.')

        items_by_id = {item['ply']: item for item in items}
        comments_by_id = {}
        for entry in parsed_response:
            if not isinstance(entry, dict):
                raise CoachingProviderError('The cloud provider returned an invalid comment.')
            move_id = entry.get('id')
            raw_comment = entry.get('comment')
            if (
                isinstance(move_id, bool)
                or not isinstance(move_id, int)
                or move_id not in items_by_id
                or not isinstance(raw_comment, str)
                or move_id in comments_by_id
            ):
                raise CoachingProviderError('The cloud provider returned an invalid comment.')
            item = items_by_id[move_id]
            comment = clean_commentary(raw_comment, item['san'])
            if not _is_humanized_comment(comment, item):
                raise CoachingProviderError('The cloud provider returned unusable commentary.')
            comments_by_id[move_id] = comment

        if set(comments_by_id) != set(items_by_id):
            raise CoachingProviderError('The cloud provider returned an incomplete batch.')
        return comments_by_id
    except CoachingProviderError:
        raise
    except Exception as error:
        app.logger.warning(
            'Cloud coaching provider %s batch failed: %s (%s)',
            provider,
            type(error).__name__,
            _redact_provider_secrets(error),
        )
        raise CoachingProviderError('The cloud coaching batch failed.') from None


def get_coaching_provider_candidates():
    provider_order = ('ollama', 'gemini', 'groq')
    if LLM_PROVIDER == 'auto':
        ordered_providers = provider_order
    elif LLM_PROVIDER in provider_order:
        ordered_providers = (LLM_PROVIDER,) + tuple(
            provider for provider in provider_order if provider != LLM_PROVIDER
        )
    else:
        raise CoachingProviderError('The configured coaching provider is unsupported.')

    configured = {
        'ollama': True,
        'gemini': bool(GEMINI_API_KEY),
        'groq': bool(GROQ_API_KEY),
    }
    candidates = [provider for provider in ordered_providers if configured[provider]]

    if 'ollama' in candidates:
        try:
            response = requests.get(OLLAMA_TAGS_URL, timeout=1.0)
            if response.status_code != 200:
                app.logger.info(
                    'Ollama health check returned HTTP %s; skipping it for this request.',
                    response.status_code,
                )
                candidates.remove('ollama')
        except requests.RequestException:
            app.logger.info('Ollama is unreachable; skipping it for this request.')
            candidates.remove('ollama')

    return candidates


def consume_coaching_rate_limit(client_ip):
    now = time.monotonic()
    cutoff = now - COACHING_RATE_WINDOW
    with _coaching_rate_lock:
        for ip, timestamps in list(_coaching_rate_hits.items()):
            fresh = [timestamp for timestamp in timestamps if timestamp > cutoff]
            if fresh:
                _coaching_rate_hits[ip] = fresh
            else:
                del _coaching_rate_hits[ip]
        timestamps = _coaching_rate_hits.setdefault(client_ip or 'unknown', [])
        if len(timestamps) >= COACHING_RATE_LIMIT:
            return False
        timestamps.append(now)
        return True


@app.route('/generate_coaching', methods=['POST'])
def generate_coaching():
    """Add coaching to client-evaluated moves and persist the completed review."""
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return jsonify({'error': 'Request body must be a JSON object.'}), 400
    pgn_text = data.get('pgn', '')
    if not isinstance(pgn_text, str) or not pgn_text.strip():
        return jsonify({'error': 'PGN string cannot be empty.'}), 400

    pgn_text = pgn_text.strip()
    if len(pgn_text) > MAX_COACHING_PGN_LENGTH:
        return jsonify({'error': 'PGN exceeds the maximum supported size.'}), 413
    if not pgn_text.startswith('['):
        pgn_text = f'[Event "Review"]\n[Result "*"]\n\n{pgn_text}'

    requested_user_color = data.get('user_color')
    if requested_user_color is not None:
        if (
            not isinstance(requested_user_color, str)
            or requested_user_color.strip().casefold() not in ('white', 'black')
        ):
            return jsonify({'error': 'User color must be "white" or "black".'}), 400
        requested_user_color = requested_user_color.strip().casefold()

    pgn_hash = hashlib.sha256(pgn_text.encode('utf-8')).hexdigest()
    game = chess.pgn.read_game(io.StringIO(pgn_text))
    if game is None:
        return jsonify({'error': 'Invalid PGN format.'}), 400

    legacy_player_color = str(data.get('player_color') or '').strip().casefold()
    req_user = str(data.get('username') or '').strip().casefold()
    white_player = game.headers.get('White', 'White')
    black_player = game.headers.get('Black', 'Black')
    target_color = requested_user_color or (
        legacy_player_color if legacy_player_color in ('white', 'black') else ''
    )
    if target_color not in ('white', 'black') and req_user:
        if req_user == black_player.strip().casefold():
            target_color = 'black'
        elif req_user == white_player.strip().casefold():
            target_color = 'white'
    if target_color not in ('white', 'black'):
        target_color = 'white'

    cached = get_cached_review(pgn_hash)
    if (
        cached
        and cached.get('cache_version') == REVIEW_CACHE_VERSION
        and cached.get('player_color') == target_color
    ):
        cached['cached'] = True
        return jsonify(cached)

    moves = data.get('moves')
    if not isinstance(moves, list):
        return jsonify({'error': 'Evaluated moves must be a list.'}), 400
    if len(moves) > MAX_COACHING_MOVES:
        return jsonify({'error': 'Game exceeds the maximum supported move count.'}), 413

    pgn_moves = list(game.mainline_moves())
    if len(moves) != len(pgn_moves):
        return jsonify({'error': 'Evaluated move count does not match the PGN.'}), 400
    if moves and not consume_coaching_rate_limit(request.remote_addr):
        return jsonify({'error': 'Coaching request limit reached. Try again later.'}), 429

    opening_name = data.get('openingName')
    if not isinstance(opening_name, str) or not opening_name.strip():
        opening_name = None
    else:
        opening_name = opening_name.strip()

    board = game.board()
    reviews = []
    coaching_items = []
    white_breakdown = {}
    black_breakdown = {}
    white_best_count = 0
    black_best_count = 0
    white_total_count = 0
    black_total_count = 0

    for index, (chess_move, item) in enumerate(zip(pgn_moves, moves)):
        if not isinstance(item, dict):
            return jsonify({'error': f'Evaluated move {index + 1} must be an object.'}), 400

        expected_san = board.san(chess_move)
        if item.get('san') != expected_san:
            return jsonify({'error': f'Evaluated move {index + 1} does not match the PGN.'}), 400

        quality_input = item.get('quality')
        quality = (
            MOVE_QUALITY_ALIASES.get(quality_input.strip().casefold())
            if isinstance(quality_input, str)
            else None
        )
        if quality is None:
            return jsonify({'error': f'Evaluated move {index + 1} has an invalid quality.'}), 400

        try:
            cpl = max(0, int(item.get('cpl', 0)))
        except (TypeError, ValueError):
            return jsonify({'error': f'Evaluated move {index + 1} has an invalid CPL.'}), 400

        mover_color = 'white' if board.turn == chess.WHITE else 'black'
        full_move_num = board.fullmove_number
        move_label = f'{full_move_num}. {expected_san}' if mover_color == 'white' else f'{full_move_num}... {expected_san}'
        best_move_san = None
        best_move_uci = item.get('bestMove')
        if isinstance(best_move_uci, str):
            try:
                best_move_san = board.san(chess.Move.from_uci(best_move_uci))
            except (ValueError, chess.InvalidMoveError, chess.IllegalMoveError):
                best_move_san = None
        board.push(chess_move)
        move_opening_name = item.get('openingName')
        if not isinstance(move_opening_name, str) or not move_opening_name.strip():
            move_opening_name = None
        else:
            move_opening_name = move_opening_name.strip()
        tactical_note = item.get('tacticalNote') or 'No immediate tactical event'
        if not isinstance(tactical_note, str) or len(tactical_note) > MAX_COACHING_NOTE_LENGTH:
            return jsonify({'error': f'Evaluated move {index + 1} has an invalid tactical note.'}), 400
        fen = item.get('fen')
        if not isinstance(fen, str) or not fen:
            fen = board.fen()

        display_quality = quality
        breakdown = white_breakdown if mover_color == 'white' else black_breakdown
        breakdown[display_quality] = breakdown.get(display_quality, 0) + 1
        if mover_color == 'white':
            white_total_count += 1
            if quality in (
                MOVE_QUALITY['BOOK'],
                MOVE_QUALITY['BEST'],
                MOVE_QUALITY['GREAT'],
                MOVE_QUALITY['BRILLIANT'],
            ):
                white_best_count += 1
        else:
            black_total_count += 1
            if quality in (
                MOVE_QUALITY['BOOK'],
                MOVE_QUALITY['BEST'],
                MOVE_QUALITY['GREAT'],
                MOVE_QUALITY['BRILLIANT'],
            ):
                black_best_count += 1

        reviews.append({
            'num': move_label,
            'quality': display_quality,
            'explanation': '',
            'fen': fen,
            'to_square': chess.square_name(chess_move.to_square),
            'cpl_loss': cpl,
        })
        coaching_items.append({
            'ply': index,
            'moveLabel': move_label,
            'moveNum': item.get('moveNum', full_move_num),
            'san': expected_san,
            'quality': quality,
            'cpl': cpl,
            'bestMove': best_move_uci,
            'bestMoveSan': best_move_san,
            'tacticalNote': tactical_note,
            'openingName': move_opening_name,
            'mover': mover_color,
        })

    if not opening_name:
        opening_name = next(
            (item['openingName'] for item in reversed(coaching_items) if item['openingName']),
            None,
        )

    try:
        provider_candidates = (
            get_coaching_provider_candidates() if coaching_items else []
        )
    except CoachingProviderError:
        return jsonify({'error': 'Server coaching provider is not configured correctly.'}), 503

    used_provider = None
    for batch_start in range(0, len(coaching_items), 25):
        batch = coaching_items[batch_start:batch_start + 25]
        unresolved = list(batch)
        for provider in provider_candidates:
            if not unresolved:
                break

            if provider == 'ollama':
                remaining = []
                for item in unresolved:
                    try:
                        raw_comment = generate_provider_comment(provider, item, target_color)
                        comment = clean_commentary(raw_comment, item['san'])
                        if not _is_humanized_comment(comment, item):
                            raise CoachingProviderError('The provider returned unusable commentary.')
                    except CoachingProviderError:
                        app.logger.warning(
                            f"{provider} failed for move {item['san']}, trying next provider..."
                        )
                        remaining.append(item)
                        continue

                    used_provider = used_provider or provider
                    reviews[item['ply']]['explanation'] = comment
                unresolved = remaining
                continue

            try:
                batch_comments = generate_cloud_batch_comments(
                    provider,
                    unresolved,
                    target_color,
                )
            except CoachingProviderError:
                for item in unresolved:
                    app.logger.warning(
                        f"{provider} failed for move {item['san']}, trying next provider..."
                    )
                continue

            used_provider = used_provider or provider
            for item in unresolved:
                reviews[item['ply']]['explanation'] = batch_comments[item['ply']]
            unresolved = []

        for item in unresolved:
            reviews[item['ply']]['explanation'] = format_fallback_comment(item)

    response_data = {
        'reviews': reviews,
        'cache_version': REVIEW_CACHE_VERSION,
        'provider': used_provider,
        'openingName': opening_name,
        'player_color': target_color,
        'summary': {
            'white_accuracy': round(white_best_count / white_total_count * 100, 1) if white_total_count else 0.0,
            'black_accuracy': round(black_best_count / black_total_count * 100, 1) if black_total_count else 0.0,
            'white_player': white_player,
            'black_player': black_player,
            'white_breakdown': white_breakdown,
            'black_breakdown': black_breakdown,
        },
        'total_moves': len(reviews),
        'offset': 0,
        'limit': len(reviews),
        'has_more': False,
        'cached': False,
    }
    save_review_to_cache(pgn_hash, pgn_text, target_color, response_data)
    return jsonify(response_data)


# =====================================================================
# REVIEW HISTORY & CACHE ENDPOINTS
# =====================================================================
@app.route('/get_review_history', methods=['GET'])
def get_review_history():
    """Returns a list of recently reviewed games from the local SQLite cache."""
    try:
        conn = sqlite3.connect(DB_PATH)
        rows = conn.execute(
            'SELECT pgn_hash, player_color, review_data, created_at FROM reviews ORDER BY created_at DESC LIMIT 50'
        ).fetchall()
        conn.close()

        history = []
        for pgn_hash, player_color, review_data_str, created_at in rows:
            try:
                data = json.loads(review_data_str)
                if data.get('cache_version') != REVIEW_CACHE_VERSION:
                    continue
                summary = data.get('summary', {})
                history.append({
                    'pgn_hash': pgn_hash,
                    'player_color': player_color,
                    'white_player': summary.get('white_player', 'White'),
                    'black_player': summary.get('black_player', 'Black'),
                    'white_accuracy': summary.get('white_accuracy', 0),
                    'black_accuracy': summary.get('black_accuracy', 0),
                    'total_moves': data.get('total_moves', 0),
                    'created_at': created_at
                })
            except Exception:
                continue

        return jsonify({'history': history})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/get_cached_hashes', methods=['GET'])
def get_cached_hashes():
    """Returns a list of all PGN hashes in the review cache for quick frontend lookup."""
    try:
        conn = sqlite3.connect(DB_PATH)
        rows = conn.execute('SELECT pgn_hash, review_data FROM reviews').fetchall()
        conn.close()
        hashes = []
        for pgn_hash, review_data in rows:
            try:
                cached = json.loads(review_data)
                if cached.get('cache_version') == REVIEW_CACHE_VERSION:
                    hashes.append(pgn_hash)
            except (json.JSONDecodeError, AttributeError, TypeError):
                continue
        return jsonify({'hashes': hashes})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    app.run(host='0.0.0.0', port=port, debug=False, threaded=True)