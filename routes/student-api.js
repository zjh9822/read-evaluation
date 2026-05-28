const express = require('express');
const db = require('../db');
const { studentAuth } = require('../middleware/auth');

const router = express.Router();

// 获取学生所在班级的测评列表（按时间倒序，最新的在前）
router.get('/api/student/assessments', studentAuth, (req, res) => {
  try {
    const { class_id } = req.student;
    const assessments = db.prepare(`
      SELECT DISTINCT a.*,
        (SELECT COUNT(*) FROM assessment_items WHERE assessment_id = a.id) as item_count,
        (SELECT GROUP_CONCAT(DISTINCT category) FROM assessment_items WHERE assessment_id = a.id) as categories,
        (SELECT COUNT(DISTINCT pr.item_id) FROM practice_records pr
              JOIN assessment_items ai ON pr.item_id = ai.id
              WHERE ai.assessment_id = a.id AND pr.student_id = ?) as completed_count
      FROM assessments a
      WHERE NOT EXISTS (SELECT 1 FROM assessment_classes ac WHERE ac.assessment_id = a.id)
         OR EXISTS (SELECT 1 FROM assessment_classes ac WHERE ac.assessment_id = a.id AND ac.class_id = ?)
      ORDER BY a.created_at DESC
    `).all(req.student.id, class_id);

    // 解析 categories
    const catLabels = { read_sentence: '句子', read_chapter: '篇章', read_word: '单词' };
    const result = assessments.map(a => ({
      ...a,
      category_labels: a.categories ? a.categories.split(',').map(c => catLabels[c]||c).join('+') : ''
    }));
    res.json(result);
  } catch (err) {
    console.error('获取测评列表失败:', err);
    res.status(500).json({ error: '服务器内部错误' });
  }
});

// 获取单个测评详情（学生视角，按 category 分组 items）
router.get('/api/student/assessment/:id', studentAuth, (req, res) => {
  try {
    const { id } = req.params;
    const assessment = db.prepare(`
      SELECT a.*,
        (SELECT name FROM classes WHERE id = (
          SELECT class_id FROM assessment_classes WHERE assessment_id = a.id LIMIT 1
        )) as class_name
      FROM assessments a
      WHERE a.id = ?
    `).get(id);
    if (!assessment) {
      return res.status(404).json({ error: '测评不存在' });
    }

    // 按 category 分组 items
    const items = db.prepare(`
      SELECT * FROM assessment_items
      WHERE assessment_id = ?
      ORDER BY category, sort_order
    `).all(id);

    const grouped = { read_sentence: [], read_chapter: [], read_word: [] };
    items.forEach(it => {
      if (grouped[it.category]) grouped[it.category].push(it);
    });

    res.json({ ...assessment, items: grouped });
  } catch (err) {
    console.error('获取测评详情失败:', err);
    res.status(500).json({ error: '服务器内部错误' });
  }
});

// 保存练习结果
router.post('/api/student/records', studentAuth, (req, res) => {
  try {
    const { item_id, total_score, accuracy_score, fluency_score, standard_score, integrity_score, is_rejected, details_json } = req.body;
    if (!item_id) {
      return res.status(400).json({ error: '缺少评测项ID' });
    }

    const item = db.prepare('SELECT * FROM assessment_items WHERE id = ?').get(item_id);
    if (!item) {
      return res.status(404).json({ error: '评测项不存在' });
    }

    const result = db.prepare(`
      INSERT INTO practice_records (student_id, item_id, total_score, accuracy_score, fluency_score, standard_score, integrity_score, is_rejected, details_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      req.student.id, item_id,
      total_score || null, accuracy_score || null, fluency_score || null,
      standard_score || null, integrity_score || null,
      is_rejected || 0, details_json || null
    );

    res.json({ id: result.lastInsertRowid });
  } catch (err) {
    console.error('保存练习结果失败:', err);
    res.status(500).json({ error: '服务器内部错误' });
  }
});

// 练习历史
router.get('/api/student/records', studentAuth, (req, res) => {
  try {
    const { assessment_id } = req.query;
    let query = `
      SELECT pr.*,
        ai.content, ai.category,
        a.title as assessment_title
      FROM practice_records pr
      JOIN assessment_items ai ON pr.item_id = ai.id
      JOIN assessments a ON ai.assessment_id = a.id
      WHERE pr.student_id = ?
    `;
    const params = [req.student.id];
    if (assessment_id) {
      query += ' AND a.id = ?';
      params.push(assessment_id);
    }
    query += ' ORDER BY pr.created_at DESC LIMIT 100';
    const records = db.prepare(query).all(...params);
    res.json(records);
  } catch (err) {
    console.error('获取练习历史失败:', err);
    res.status(500).json({ error: '服务器内部错误' });
  }
});

// 获取所有评测内容按类别分组（学生首页用）
router.get('/api/student/content-by-category', studentAuth, (req, res) => {
  try {
    const { class_id } = req.student;
    const result = { read_sentence: [], read_chapter: [], read_word: [] };

    const assessments = db.prepare(`
      SELECT DISTINCT id, title FROM assessments
      WHERE NOT EXISTS (SELECT 1 FROM assessment_classes ac WHERE ac.assessment_id = assessments.id)
         OR EXISTS (SELECT 1 FROM assessment_classes ac WHERE ac.assessment_id = assessments.id AND ac.class_id = ?)
      ORDER BY created_at DESC
    `).all(class_id);

    for (const a of assessments) {
      const items = db.prepare(
        'SELECT category, content FROM assessment_items WHERE assessment_id = ? ORDER BY sort_order'
      ).all(a.id);
      items.forEach(it => {
        if (result[it.category]) {
          result[it.category].push({
            assessment_id: a.id,
            assessment_title: a.title,
            content: it.content
          });
        }
      });
    }

    res.json(result);
  } catch (err) {
    console.error('获取评测内容失败:', err);
    res.status(500).json({ error: '服务器内部错误' });
  }
});

// 获取学生信息
router.get('/api/student/info', studentAuth, (req, res) => {
  try {
    const totalPractices = db.prepare('SELECT COUNT(*) as cnt FROM practice_records WHERE student_id = ?').get(req.student.id);
    const bestScore = db.prepare('SELECT MAX(total_score) as score FROM practice_records WHERE student_id = ?').get(req.student.id);
    res.json({
      ...req.student,
      practice_count: totalPractices.cnt,
      highest_score: bestScore.score
    });
  } catch (err) {
    console.error('获取学生信息失败:', err);
    res.status(500).json({ error: '服务器内部错误' });
  }
});

module.exports = router;
