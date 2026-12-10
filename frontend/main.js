import { app, BrowserWindow } from 'electron';
import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow = null;
let pythonProcess = null;

function startPythonBackend() {
  const rootDir = path.resolve(__dirname, '..');
  const pythonExecutable = process.platform === 'win32' ? 'python' : 'python3';

  console.log('Starting local Python backend server...');
  pythonProcess = spawn(pythonExecutable, ['app.py'], {
    cwd: rootDir,
    env: { ...process.env, PORT: '5000' },
  });

  pythonProcess.stdout?.on('data', (data) => {
    console.log(`[Python Backend]: ${data.toString()}`);
  });

  pythonProcess.stderr?.on('data', (data) => {
    console.error(`[Python Backend Error]: ${data.toString()}`);
  });

  pythonProcess.on('close', (code) => {
    console.log(`Python backend process exited with code ${code}`);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 768,
    title: 'CheckMate.ai — Desktop',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
  } else {
    mainWindow.loadFile(path.join(__dirname, 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  startPythonBackend();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (pythonProcess) {
    pythonProcess.kill();
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
