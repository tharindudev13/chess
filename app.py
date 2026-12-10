import os
import shutil
import platform
import tarfile
import concurrent.futures
import io
import json
import hashlib
import sqlite3
import time
import urllib.request
import urllib.error
import chess
import chess.pgn
from flask import Flask, request, jsonify
from flask_cors import CORS
from stockfish import Stockfish
from google import genai
from google.genai import types
from dotenv import load_dotenv

load_dotenv()

app = Flask(__name__)
CORS(app, resources={r"/*": {"origins": "*"}})

# =====================================================================
# SQLITE REVIEW CACHE — Persistent local storage for reviewed games
# =====================================================================
DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'chess_reviews.db')
REVIEW_CACHE_VERSION = 10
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
    if os.path.exists(local_bin):
        return local_bin

    print("Stockfish not found on Linux/Render. Downloading binary automatically...")
    os.makedirs(bin_dir, exist_ok=True)
    tar_path = os.path.join(bin_dir, "stockfish.tar")
    url = "https://github.com/official-stockfish/Stockfish/releases/latest/download/stockfish-ubuntu-x86-64-avx2.tar"
    try:
        urllib.request.urlretrieve(url, tar_path)
        with tarfile.open(tar_path, "r:*") as tar:
            for member in tar.getmembers():
                if "stockfish-ubuntu" in member.name and not member.isdir():
                    f = tar.extractfile(member)
                    if f:
                        with open(local_bin, "wb") as out:
                            out.write(f.read())
                        os.chmod(local_bin, 0o755)
                        print(f"Stockfish binary downloaded successfully to {local_bin}")
                        break
        if os.path.exists(tar_path):
            os.remove(tar_path)
        if os.path.exists(local_bin):
            return local_bin
    except Exception as e:
        print(f"Failed auto-downloading Stockfish binary on Render: {e}")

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
    if os.path.exists(local_bin):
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
# CONFIG & PERSISTENT GEMINI API KEY MANAGEMENT FOR DESKTOP
# =====================================================================
@app.route('/get_config', methods=['GET'])
def get_config():
    """Returns local desktop configuration including saved Gemini API Key."""
    api_key = os.environ.get('GEMINI_API_KEY', '')
    return jsonify({'gemini_api_key': api_key})

@app.route('/save_config', methods=['POST'])
def save_config():
    """Persists Gemini API Key to local .env file on user's desktop."""
    data = request.json or {}
    api_key = data.get('gemini_api_key', '').strip()

    if api_key:
        os.environ['GEMINI_API_KEY'] = api_key
        try:
            env_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '.env')
            lines = []
            if os.path.exists(env_path):
                with open(env_path, 'r', encoding='utf-8') as f:
                    lines = [l for l in f.readlines() if not l.startswith('GEMINI_API_KEY=')]
            lines.append(f'GEMINI_API_KEY={api_key}\n')
            with open(env_path, 'w', encoding='utf-8') as f:
                f.writelines(lines)
        except Exception as e:
            print(f"Warning: Failed to save .env file: {e}")
        return jsonify({'success': True, 'message': 'API key saved locally.'})
    else:
        os.environ.pop('GEMINI_API_KEY', None)
        return jsonify({'success': True, 'message': 'API key cleared.'})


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
@app.route('/fetch_user_games', methods=['POST'])
def fetch_user_games():
    data = request.json or {}
    username = data.get('username', '').strip()

    if not username:
        return jsonify({'error': 'Username is required.'}), 400

    try:
        archives_url = f"https://api.chess.com/pub/player/{username}/games/archives"
        req = urllib.request.Request(
            archives_url,
            headers={'User-Agent': 'ChessWorkspaceApp/1.0'}
        )
        with urllib.request.urlopen(req) as resp:
            archives_data = json.loads(resp.read().decode('utf-8'))

        archives = archives_data.get('archives', [])
        if not archives:
            return jsonify({'games': []})

        raw_games = []
        # Collect up to 50 recent games across recent monthly archives for pagination
        for archive_url in reversed(archives):
            try:
                req_month = urllib.request.Request(
                    archive_url,
                    headers={'User-Agent': 'ChessWorkspaceApp/1.0'}
                )
                with urllib.request.urlopen(req_month) as resp_month:
                    month_data = json.loads(resp_month.read().decode('utf-8'))
                    month_games = month_data.get('games', [])
                    # Append in reverse order (newest first)
                    raw_games.extend(reversed(month_games))
            except Exception:
                continue

            if len(raw_games) >= 50:
                break

        # Slice the latest 50 games for local pagination
        recent_games = raw_games[:50]

        parsed_games = []
        target_user = username.lower()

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
            time_class = g.get('time_class', 'blitz').capitalize()
            time_control = g.get('time_control', '')

            user_is_white = (white_user.lower() == target_user)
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
            })

        return jsonify({'games': parsed_games})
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
    cached = get_cached_review(pgn_hash)
    if cached and cached.get('cache_version') == REVIEW_CACHE_VERSION:
        cached['cached'] = True
        return jsonify(cached)
    return jsonify({'cached': False})


def parse_coaching_comments(raw_text):
    """Parse a JSON object from model output, allowing a surrounding code fence."""
    if not isinstance(raw_text, str):
        return {}

    text = raw_text.strip()
    if text.startswith('```'):
        text = text.split('\n', 1)[-1].rsplit('```', 1)[0].strip()

    try:
        start = text.index('{')
        parsed, _ = json.JSONDecoder().raw_decode(text[start:])
    except (ValueError, json.JSONDecodeError):
        return {}

    if not isinstance(parsed, dict):
        return {}
    return {
        str(key): value.strip()
        for key, value in parsed.items()
        if isinstance(value, str) and value.strip()
    }


def fallback_coaching_comment(item, target_color):
    """Build readable coaching without exposing internal tactical notes."""
    label = item['moveLabel']
    quality = item['quality']
    actor = 'You' if item['mover'] == target_color else 'Your opponent'
    best_move = item.get('bestMoveSan')

    if quality == MOVE_QUALITY['BOOK']:
        opening_name = item.get('openingName')
        if opening_name:
            return f'{label} follows the {opening_name}, supporting its typical development plan.'
        return f'{label} follows opening principles and supports central control.'
    if quality == MOVE_QUALITY['BRILLIANT']:
        return f'{actor} found a brilliant sacrifice with {label}, creating strong attacking chances.'
    if quality == MOVE_QUALITY['GREAT']:
        return f"{actor} found a great move with {label}, changing the game's direction."
    if quality == MOVE_QUALITY['BEST']:
        return f'{actor} played {label}, keeping the position well coordinated.'
    if quality == MOVE_QUALITY['EXCELLENT']:
        return f'{actor} played {label}, an excellent continuation that preserves the position.'
    if quality == MOVE_QUALITY['GOOD']:
        return f'{actor} played {label}, a solid move that maintains good piece activity.'
    if quality == MOVE_QUALITY['MISS']:
        suggestion = f' {best_move} was the stronger choice.' if best_move else ' Look for a way to keep the advantage.'
        return f'{actor} missed an opportunity with {label}.{suggestion}'
    if quality == MOVE_QUALITY['INACCURACY']:
        suggestion = f' {best_move} was more precise.' if best_move else ' A more active continuation was available.'
        return f'{actor} played {label} inaccurately.{suggestion}'
    if quality == MOVE_QUALITY['MISTAKE']:
        suggestion = f' {best_move} would have kept the position solid.' if best_move else ' Choose a safer continuation next time.'
        return f'{actor} made a mistake with {label}.{suggestion}'
    suggestion = f' {best_move} was needed to avoid serious trouble.' if best_move else ' Take extra care to protect your position.'
    return f'{actor} blundered with {label}.{suggestion}'


@app.route('/generate_coaching', methods=['POST'])
def generate_coaching():
    """Add coaching to client-evaluated moves and persist the completed review."""
    data = request.get_json(silent=True) or {}
    pgn_text = data.get('pgn', '')
    if not isinstance(pgn_text, str) or not pgn_text.strip():
        return jsonify({'error': 'PGN string cannot be empty.'}), 400

    pgn_text = pgn_text.strip()
    if not pgn_text.startswith('['):
        pgn_text = f'[Event "Review"]\n[Result "*"]\n\n{pgn_text}'

    pgn_hash = hashlib.sha256(pgn_text.encode('utf-8')).hexdigest()
    cached = get_cached_review(pgn_hash)
    if cached and cached.get('cache_version') == REVIEW_CACHE_VERSION:
        cached['cached'] = True
        return jsonify(cached)

    game = chess.pgn.read_game(io.StringIO(pgn_text))
    if game is None:
        return jsonify({'error': 'Invalid PGN format.'}), 400

    moves = data.get('moves')
    if not isinstance(moves, list):
        return jsonify({'error': 'Evaluated moves must be a list.'}), 400

    pgn_moves = list(game.mainline_moves())
    if len(moves) != len(pgn_moves):
        return jsonify({'error': 'Evaluated move count does not match the PGN.'}), 400

    req_color = str(data.get('player_color') or '').lower()
    req_user = str(data.get('username') or '').lower()
    white_player = game.headers.get('White', 'White')
    black_player = game.headers.get('Black', 'Black')
    target_color = req_color
    if target_color not in ('white', 'black') and req_user:
        if req_user in black_player.lower():
            target_color = 'black'
        elif req_user in white_player.lower():
            target_color = 'white'
    if target_color not in ('white', 'black'):
        target_color = 'white'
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
        tactical_note = str(item.get('tacticalNote') or 'No immediate tactical event')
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

    llm_coaching_items = coaching_items
    api_key = request.headers.get('X-Gemini-API-Key') or os.environ.get('GEMINI_API_KEY')
    client = None
    if llm_coaching_items and api_key and api_key.strip():
        try:
            client = genai.Client(api_key=api_key.strip())
        except Exception as error:
            print(f"Notice: Gemini client init warning: {error}")

    for batch_start in range(0, len(llm_coaching_items), 15):
        batch = llm_coaching_items[batch_start:batch_start + 15]
        batch_comments = {}
        if client:
            user_color = target_color.upper()
            opponent_color = 'BLACK' if target_color == 'white' else 'WHITE'
            prompt_moves = [{
                'ply': item['ply'],
                'moveNum': item['moveNum'],
                'san': item['san'],
                'mover': item['mover'],
                'quality': item['quality'],
                'cpl': item['cpl'],
                'bestMove': item['bestMoveSan'],
                'openingName': item['openingName'],
                'tacticalNote': item['tacticalNote'],
            } for item in batch]
            prompt = (
                f'You are a friendly, concise chess coach. The user played {user_color}; '
                f'the opponent played {opponent_color}. Write one natural, beginner-friendly '
                'comment for every move. Address the user directly for their moves and describe '
                'the opponent in third person. Do not repeat move notation or mention engines, '
                'centipawns, CPL, or FEN. Explain each Book move specifically; use openingName '
                'only for its own ply, never to label earlier moves retroactively. '
                'Each comment must be 8-12 words. '
                'Return only a JSON object mapping each move ply string to its comment.\n'
                f'Moves: {json.dumps(prompt_moves, separators=(",", ":"))}'
            )

            for attempt in range(3):
                raw_text = None
                for model in ('gemini-3.5-flash-lite', 'gemini-2.0-flash', 'gemini-1.5-flash'):
                    try:
                        response = client.models.generate_content(
                            model=model,
                            contents=prompt,
                            config=types.GenerateContentConfig(temperature=0.2),
                        )
                        if response and response.text:
                            raw_text = response.text
                            break
                    except Exception as model_error:
                        print(f'Model {model} notice: {model_error}')

                parsed_comments = parse_coaching_comments(raw_text)
                for item in batch:
                    comment = parsed_comments.get(str(item['ply']))
                    if comment:
                        batch_comments[item['ply']] = comment

                missing_plies = [item['ply'] for item in batch if item['ply'] not in batch_comments]
                if not missing_plies:
                    break
                print(
                    f'Gemini coaching batch {batch_start // 15 + 1} missing '
                    f'{len(missing_plies)} comments; retry {attempt + 1}/3.'
                )
                if attempt < 2:
                    time.sleep(0.5 * (attempt + 1))

        for item in batch:
            comment = batch_comments.get(item['ply'])
            if not comment:
                comment = fallback_coaching_comment(item, target_color)
            reviews[item['ply']]['explanation'] = comment

        if batch_start + 15 < len(llm_coaching_items):
            time.sleep(0.25)

    response_data = {
        'reviews': reviews,
        'cache_version': REVIEW_CACHE_VERSION,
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