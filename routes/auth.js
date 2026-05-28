const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { generateToken, adminAuth, teacherAuth } = require('../middleware/auth');

const router = express.Router();

// ========== 管理员：教师管理 ==========

// 获取教师列表（管理员专用）
router.get('/api/teachers', adminAuth, (req, res) => {
  const teachers = db.prepare(`
    SELECT t.id, t.username, t.role, t.created_at,
      GROUP_CONCAT(DISTINCT c.name) as class_names
    FROM teachers t
    LEFT JOIN teacher_classes tc ON t.id = tc.teacher_id
    LEFT JOIN classes c ON tc.class_id = c.id
    WHERE t.role = 'teacher'
    GROUP BY t.id
    ORDER BY t.id
  `).all();
  // 解析 class_names
  const result = teachers.map(t => ({
    ...t,
    class_names: t.class_names ? t.class_names.split(',') : []
  }));
  res.json(result);
});

// 新增教师（管理员专用）
router.post('/api/teachers', adminAuth, (req, res) => {
  const { username, password, class_ids } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: '用户名和密码不能为空' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: '密码至少6位' });
  }

  const exist = db.prepare('SELECT id FROM teachers WHERE username = ?').get(username);
  if (exist) {
    return res.status(400).json({ error: '用户名已存在' });
  }

  const passwordHash = bcrypt.hashSync(password, 10);

  const insertTeacher = db.transaction(() => {
    const result = db.prepare("INSERT INTO teachers (username, password_hash, role) VALUES (?, ?, 'teacher')").run(username, passwordHash);
    const teacherId = result.lastInsertRowid;

    // 关联班级
    if (Array.isArray(class_ids)) {
      const insertTc = db.prepare('INSERT OR IGNORE INTO teacher_classes (teacher_id, class_id) VALUES (?, ?)');
      class_ids.forEach(cid => insertTc.run(teacherId, parseInt(cid)));
    }

    return teacherId;
  });

  try {
    insertTeacher();
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: '创建失败: ' + e.message });
  }
});

// 更新教师（管理员专用）- 用户名 / 密码 / 任教班级
router.put('/api/teachers/:id', adminAuth, (req, res) => {
  const { id } = req.params;
  const { username, password, class_ids } = req.body;

  const exist = db.prepare("SELECT * FROM teachers WHERE id = ? AND role = 'teacher'").get(id);
  if (!exist) {
    return res.status(404).json({ error: '教师不存在' });
  }

  // 检查用户名是否被其他教师占用
  if (username && username !== exist.username) {
    const dup = db.prepare("SELECT id FROM teachers WHERE username = ? AND id != ?").get(username, id);
    if (dup) {
      return res.status(400).json({ error: '用户名已被占用' });
    }
  }

  const updateTeacher = db.transaction(() => {
    // 更新用户名
    if (username && username !== exist.username) {
      db.prepare('UPDATE teachers SET username = ? WHERE id = ?').run(username, id);
    }
    // 更新密码
    if (password && password.length >= 6) {
      const newHash = bcrypt.hashSync(password, 10);
      db.prepare('UPDATE teachers SET password_hash = ? WHERE id = ?').run(newHash, id);
    }

    // 更新任教班级
    db.prepare('DELETE FROM teacher_classes WHERE teacher_id = ?').run(id);
    if (Array.isArray(class_ids)) {
      const insertTc = db.prepare('INSERT OR IGNORE INTO teacher_classes (teacher_id, class_id) VALUES (?, ?)');
      class_ids.forEach(cid => insertTc.run(parseInt(id), parseInt(cid)));
    }
  });

  try {
    updateTeacher();
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: '更新失败: ' + e.message });
  }
});

// 删除教师（管理员专用）
router.delete('/api/teachers/:id', adminAuth, (req, res) => {
  const { id } = req.params;
  const exist = db.prepare("SELECT * FROM teachers WHERE id = ? AND role = 'teacher'").get(id);
  if (!exist) {
    return res.status(404).json({ error: '教师不存在' });
  }
  db.prepare('DELETE FROM teachers WHERE id = ?').run(id);
  res.json({ success: true });
});

// 获取所有班级（用于管理员分配班级给教师）
router.get('/api/all-classes', teacherAuth, (req, res) => {
  const classes = db.prepare('SELECT id, name FROM classes ORDER BY id').all();
  res.json(classes);
});

// 获取单个教师详情（管理员专用）
router.get('/api/teachers/:id', adminAuth, (req, res) => {
  const teacher = db.prepare(`
    SELECT t.*, GROUP_CONCAT(tc.class_id) as class_ids
    FROM teachers t
    LEFT JOIN teacher_classes tc ON t.id = tc.teacher_id
    WHERE t.id = ? AND t.role = 'teacher'
    GROUP BY t.id
  `).get(req.params.id);
  if (!teacher) {
    return res.status(404).json({ error: '教师不存在' });
  }
  const classIds = teacher.class_ids ? teacher.class_ids.split(',').map(Number) : [];
  res.json({ ...teacher, class_ids: classIds });
});
router.get('/api/my-classes', teacherAuth, (req, res) => {
  const classes = db.prepare(`
    SELECT c.*,
      (SELECT COUNT(*) FROM students WHERE class_id = c.id) as student_count
    FROM classes c
    JOIN teacher_classes tc ON c.id = tc.class_id
    WHERE tc.teacher_id = ?
    ORDER BY c.id
  `).all(req.teacher.id);
  res.json(classes);
});

// ========== 教师：修改自己的密码 ==========
router.put('/api/teacher/password', teacherAuth, (req, res) => {
  const { oldPassword, newPassword } = req.body;
  if (!oldPassword || !newPassword) {
    return res.status(400).json({ error: '请输入旧密码和新密码' });
  }
  if (newPassword.length < 6) {
    return res.status(400).json({ error: '新密码至少6位' });
  }

  const teacher = db.prepare('SELECT * FROM teachers WHERE id = ?').get(req.teacher.id);
  if (!teacher || !bcrypt.compareSync(oldPassword, teacher.password_hash)) {
    return res.status(401).json({ error: '旧密码错误' });
  }

  const newHash = bcrypt.hashSync(newPassword, 10);
  db.prepare('UPDATE teachers SET password_hash = ? WHERE id = ?').run(newHash, req.teacher.id);
  res.json({ success: true, message: '密码修改成功' });
});

// ========== 学生登录 ==========
router.post('/api/student/login', (req, res) => {
  const { class_id, name } = req.body;
  if (!class_id || !name) {
    return res.status(400).json({ error: '请选择班级并填写姓名' });
  }

  const student = db.prepare(
    'SELECT s.*, c.name as class_name FROM students s JOIN classes c ON s.class_id = c.id WHERE s.class_id = ? AND s.name = ?'
  ).get(class_id, name.trim());

  if (!student) {
    return res.status(401).json({ error: '班级或姓名不匹配' });
  }

  const token = generateToken({
    id: student.id,
    student_no: student.student_no,
    name: student.name,
    class_id: student.class_id,
    class_name: student.class_name,
    role: 'student'
  });

  res.json({
    token,
    student: {
      id: student.id,
      student_no: student.student_no,
      name: student.name,
      class_id: student.class_id,
      class_name: student.class_name
    }
  });
});

// ========== 教师登录（支持 admin 和 teacher）==========
router.post('/api/teacher/login', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: '用户名和密码不能为空' });
  }

  const teacher = db.prepare('SELECT * FROM teachers WHERE username = ?').get(username);
  if (!teacher || !bcrypt.compareSync(password, teacher.password_hash)) {
    return res.status(401).json({ error: '用户名或密码错误' });
  }

  const token = generateToken({ id: teacher.id, username: teacher.username, role: teacher.role });
  res.json({ token, username: teacher.username, role: teacher.role });
});

// 检查是否需要初始化（无任何教师/管理员时）
router.get('/api/teacher/check-init', (req, res) => {
  const count = db.prepare('SELECT COUNT(*) as cnt FROM teachers').get();
  res.json({ needInit: count.cnt === 0 });
});

// 首次初始化（创建管理员）
router.post('/api/teacher/init', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: '用户名和密码不能为空' });
  }
  const count = db.prepare('SELECT COUNT(*) as cnt FROM teachers').get();
  if (count.cnt > 0) {
    return res.status(400).json({ error: '已初始化，不能重复操作' });
  }

  const passwordHash = bcrypt.hashSync(password, 10);
  db.prepare("INSERT INTO teachers (username, password_hash, role) VALUES (?, ?, 'admin')").run(username, passwordHash);

  const token = generateToken({ id: 1, username, role: 'admin' });
  res.json({ token, username, role: 'admin' });
});

module.exports = router;
