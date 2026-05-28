const { spawn } = require('child_process');
const fs = require('fs');

// Kill existing node processes for this app
const { execSync } = require('child_process');
try { execSync('taskkill /F /IM node.exe 2>nul'); } catch(e) {}

setTimeout(() => {
  const server = spawn('node', ['server.js'], {
    cwd: 'D:\\WORK2\\read-evaluation-app',
    env: { ...process.env, PORT: '3456' },
    detached: true,
    stdio: 'ignore'
  });
  server.unref();
  console.log('Server started, PID:', server.pid);
  process.exit(0);
}, 1000);
