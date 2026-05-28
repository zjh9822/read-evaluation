const express = require('express');
const db = require('../db');
const { teacherAuth, adminAuth } = require('../middleware/auth');

const router = express.Router();

// 获取班级列表（公开接口，只返回 id 和 name，供学生登录页使用）
router.get('/api/classes/names', (req, res) => {
  const classes = db.prepare('SELECT id, name FROM classes ORDER BY id').all();
  res.json(classes);
});

// 获取班级列表（教师专用，含学生人数统计）
// 管理员：看到所有班级；教师：看到自己任教的班级
router.get('/api/classes', teacherAuth, (req, res) => {
  let classes;
  if (req.teacher.role === 'admin') {
    classes = db.prepare(`
      SELECT c.*, (SELECT COUNT(*) FROM students WHERE class_id = c.id) as student_count
      FROM classes c ORDER BY c.id
    `).all();
  } else {
    classes = db.prepare(`
      SELECT c.*, (SELECT COUNT(*) FROM students WHERE class_id = c.id) as student_count
      FROM classes c
      JOIN teacher_classes tc ON c.id = tc.class_id
      WHERE tc.teacher_id = ?
      ORDER BY c.id
    `).all(req.teacher.id);
  }
  res.json(classes);
});

// 新增班级（管理员和教师都可以）
router.post('/api/classes', teacherAuth, (req, res) => {
  const { name } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ error: '班级名称不能为空' });
  }

  const existing = db.prepare('SELECT id FROM classes WHERE name = ?').get(name.trim());
  if (existing) {
    return res.status(400).json({ error: '班级名称已存在' });
  }

  const result = db.prepare('INSERT INTO classes (name) VALUES (?)').run(name.trim());
  const classId = result.lastInsertRowid;

  // 如果是教师（非管理员），自动关联该班级
  if (req.teacher.role === 'teacher') {
    db.prepare('INSERT OR IGNORE INTO teacher_classes (teacher_id, class_id) VALUES (?, ?)').run(req.teacher.id, classId);
  }

  res.json({ id: classId, name: name.trim() });
});

// 删除班级（仅管理员）
router.delete('/api/classes/:id', adminAuth, (req, res) => {
  const { id } = req.params;
  const cls = db.prepare('SELECT * FROM classes WHERE id = ?').get(id);
  if (!cls) {
    return res.status(404).json({ error: '班级不存在' });
  }

  db.prepare('DELETE FROM classes WHERE id = ?').run(id);
  res.json({ success: true });
});

module.exports = router;
