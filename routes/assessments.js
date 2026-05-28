const express = require('express');
const db = require('../db');
const { teacherAuth, adminAuth } = require('../middleware/auth');

const router = express.Router();

// ========== 测评管理：三个题型合并在一个页面发布 ==========

// 获取测评列表
// 管理员：看所有；教师：看自己创建的 + 自己任教班级的
router.get('/api/assessments', teacherAuth, (req, res) => {
  let assessments;
  if (req.teacher.role === 'admin') {
    assessments = db.prepare(`
      SELECT a.*,
        (SELECT COUNT(*) FROM assessment_items WHERE assessment_id = a.id) as item_count,
        (SELECT GROUP_CONCAT(DISTINCT category) FROM assessment_items WHERE assessment_id = a.id) as categories
      FROM assessments a
      ORDER BY a.created_at DESC
    `).all();
  } else {
    assessments = db.prepare(`
      SELECT DISTINCT a.*,
        (SELECT COUNT(*) FROM assessment_items WHERE assessment_id = a.id) as item_count,
        (SELECT GROUP_CONCAT(DISTINCT category) FROM assessment_items WHERE assessment_id = a.id) as categories
      FROM assessments a
      LEFT JOIN assessment_classes ac ON a.id = ac.assessment_id
      LEFT JOIN teacher_classes tc ON ac.class_id = tc.class_id
      WHERE a.created_by = ? OR tc.teacher_id = ?
      ORDER BY a.created_at DESC
    `).all(req.teacher.id, req.teacher.id);
  }

  // 解析班级名称列表
  assessments.forEach(a => {
    a.category_labels = '任务';
    // 获取关联的班级名称列表
    const classRows = db.prepare(`
      SELECT c.id, c.name FROM classes c
      JOIN assessment_classes ac ON c.id = ac.class_id
      WHERE ac.assessment_id = ?
    `).all(a.id);
    if (classRows.length > 0) {
      a.class_name = classRows.map(r => r.name).join('、');
      a.class_ids = classRows.map(r => r.id);
    } else if (a.class_id) {
      // 兼容旧数据：直接从 assessments.class_id 读取
      const cls = db.prepare('SELECT name FROM classes WHERE id = ?').get(a.class_id);
      a.class_name = cls ? cls.name : '';
      a.class_ids = [a.class_id];
    } else {
      a.class_name = '';
      a.class_ids = [];
    }
  });

  res.json(assessments);
});

// 获取测评详情（含 items，按 category 分组）
router.get('/api/assessments/:id', teacherAuth, (req, res) => {
  const { id } = req.params;
  const assessment = db.prepare(`
    SELECT a.*, c.name as class_name
    FROM assessments a
    LEFT JOIN classes c ON a.class_id = c.id
    WHERE a.id = ?
  `).get(id);
  if (!assessment) {
    return res.status(404).json({ error: '测评不存在' });
  }

  // 按 category 分组 items
  const items = db.prepare(
    'SELECT * FROM assessment_items WHERE assessment_id = ? ORDER BY category, sort_order'
  ).all(id);

  const grouped = { read_sentence: [], read_chapter: [], read_word: [] };
  items.forEach(it => {
    if (grouped[it.category]) grouped[it.category].push(it);
  });

  // 获取关联班级ID列表
  const classRows = db.prepare('SELECT class_id FROM assessment_classes WHERE assessment_id = ?').all(id);
  const class_ids = classRows.length > 0 ? classRows.map(r => r.class_id) : (assessment.class_id ? [assessment.class_id] : []);

  res.json({ ...assessment, items: grouped, class_ids });
});

// 创建测评（统一任务文本）
router.post('/api/assessments', teacherAuth, (req, res) => {
  const { title, class_ids, task_text } = req.body;
  if (!title) {
    return res.status(400).json({ error: '标题不能为空' });
  }
  if (!task_text || !task_text.trim()) {
    return res.status(400).json({ error: '请输入任务文本' });
  }

  const createAssessment = db.transaction(() => {
    const result = db.prepare(
      'INSERT INTO assessments (title, class_id, created_by) VALUES (?, ?, ?)'
    ).run(title.trim(), null, req.teacher.id);

    const assessmentId = result.lastInsertRowid;
    // 将整段文本按换行拆分为多条，统一存入 read_sentence 类别
    const lines = task_text.trim().split(/\n+/).filter(l => l.trim());
    const insertItem = db.prepare(
      'INSERT INTO assessment_items (assessment_id, category, sort_order, content) VALUES (?, ?, ?, ?)'
    );
    lines.forEach((line, index) => {
      insertItem.run(assessmentId, 'read_sentence', index, line.trim());
    });

    // 写入关联班级（空数组/不传 = 全年级）
    const insertClass = db.prepare(
      'INSERT OR IGNORE INTO assessment_classes (assessment_id, class_id) VALUES (?, ?)'
    );
    if (Array.isArray(class_ids) && class_ids.length > 0) {
      class_ids.forEach(cid => insertClass.run(assessmentId, cid));
    }

    return assessmentId;
  });

  try {
    const assessmentId = createAssessment();
    const assessment = db.prepare(`
      SELECT a.*, c.name as class_name
      FROM assessments a
      LEFT JOIN classes c ON a.class_id = c.id
      WHERE a.id = ?
    `).get(assessmentId);
    const classRows = db.prepare('SELECT class_id FROM assessment_classes WHERE assessment_id = ?').all(assessmentId);
    res.json({ ...assessment, class_ids: classRows.map(r => r.class_id) });
  } catch (e) {
    res.status(500).json({ error: '创建失败: ' + e.message });
  }
});

// 编辑测评
router.put('/api/assessments/:id', teacherAuth, (req, res) => {
  const { id } = req.params;
  const { title, class_ids, task_text } = req.body;

  const existing = db.prepare('SELECT * FROM assessments WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: '测评不存在' });
  }

  // 权限：管理员或创建者
  if (req.teacher.role !== 'admin' && existing.created_by !== req.teacher.id) {
    return res.status(403).json({ error: '无权编辑该测评' });
  }

  const updateAssessment = db.transaction(() => {
    db.prepare('UPDATE assessments SET title = ?, class_id = ? WHERE id = ?').run(
      title.trim(), null, id
    );

    // 删除旧 items，重新插入
    db.prepare('DELETE FROM assessment_items WHERE assessment_id = ?').run(id);

    const lines = (task_text || '').trim().split(/\n+/).filter(l => l.trim());
    const insertItem = db.prepare(
      'INSERT INTO assessment_items (assessment_id, category, sort_order, content) VALUES (?, ?, ?, ?)'
    );
    lines.forEach((line, index) => {
      insertItem.run(parseInt(id), 'read_sentence', index, line.trim());
    });

    // 同步关联班级：先删后插
    const insertClass = db.prepare(
      'INSERT OR IGNORE INTO assessment_classes (assessment_id, class_id) VALUES (?, ?)'
    );
    db.prepare('DELETE FROM assessment_classes WHERE assessment_id = ?').run(parseInt(id));
    if (Array.isArray(class_ids) && class_ids.length > 0) {
      class_ids.forEach(cid => insertClass.run(parseInt(id), cid));
    }
  });

  try {
    updateAssessment();
    const assessment = db.prepare(`
      SELECT a.*, c.name as class_name
      FROM assessments a
      LEFT JOIN classes c ON a.class_id = c.id
      WHERE a.id = ?
    `).get(id);
    const classRows = db.prepare('SELECT class_id FROM assessment_classes WHERE assessment_id = ?').all(parseInt(id));
    res.json({ ...assessment, class_ids: classRows.map(r => r.class_id) });
  } catch (e) {
    res.status(500).json({ error: '更新失败: ' + e.message });
  }
});

// 删除测评
router.delete('/api/assessments/:id', teacherAuth, (req, res) => {
  const { id } = req.params;
  const assessment = db.prepare('SELECT * FROM assessments WHERE id = ?').get(id);
  if (!assessment) {
    return res.status(404).json({ error: '测评不存在' });
  }

  // 权限：管理员或创建者
  if (req.teacher.role !== 'admin' && assessment.created_by !== req.teacher.id) {
    return res.status(403).json({ error: '无权删除该测评' });
  }

  db.prepare('DELETE FROM assessments WHERE id = ?').run(id);
  res.json({ success: true });
});

module.exports = router;
