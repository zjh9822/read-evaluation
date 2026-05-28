const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'read-eval-secret-key-2026';
const JWT_EXPIRES = '24h';

function generateToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES });
}

function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

// 教师或管理员通用认证
function teacherAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: '未登录' });
  }
  try {
    const decoded = verifyToken(authHeader.slice(7));
    if (decoded.role !== 'teacher' && decoded.role !== 'admin') {
      return res.status(403).json({ error: '无权限' });
    }
    req.teacher = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: '登录已过期，请重新登录' });
  }
}

// 仅管理员
function adminAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: '未登录' });
  }
  try {
    const decoded = verifyToken(authHeader.slice(7));
    if (decoded.role !== 'admin') {
      return res.status(403).json({ error: '需要管理员权限' });
    }
    req.teacher = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: '登录已过期，请重新登录' });
  }
}

function studentAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: '未登录' });
  }
  try {
    const decoded = verifyToken(authHeader.slice(7));
    if (decoded.role !== 'student') {
      return res.status(403).json({ error: '无权限' });
    }
    req.student = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: '登录已过期，请重新登录' });
  }
}

module.exports = { generateToken, verifyToken, teacherAuth, adminAuth, studentAuth };
