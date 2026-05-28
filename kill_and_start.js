const { execSync } = require('child_process');
try { execSync('taskkill /F /IM node.exe 2>nul', { stdio: 'ignore' }); } catch(e) {}
console.log('Killed existing nodes');
