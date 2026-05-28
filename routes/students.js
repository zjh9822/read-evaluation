const express = require('express');
const multer = require('multer');
const ExcelJS = require('exceljs');
const path = require('path');
const db = require('../db');
const { teacherAuth, adminAuth } = require('../middleware/auth');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext === '.xlsx' || ext === '.xls') {
      cb(null, true);
    } else {
      cb(new Error('只支持 .xlsx 或 .xls 文件'));
    }
  },
  limits: { fileSize: 5 * 1024 * 1024 }
});

// ========== 学生管理：获取班级+学生（左右分栏数据）==========
// 管理员：看到所有；教师：只看到自己任教的班级
router.get('/api/students', teacherAuth, (req, res) => {
  let classes;
  if (req.teacher.role === 'admin') {
    classes = db.prepare(`
      SELECT c.*,
        (SELECT COUNT(*) FROM students WHERE class_id = c.id) as student_count
      FROM classes c
      ORDER BY c.id
    `).all();
  } else {
    classes = db.prepare(`
      SELECT c.*,
        (SELECT COUNT(*) FROM students WHERE class_id = c.id) as student_count
      FROM classes c
      JOIN teacher_classes tc ON c.id = tc.class_id
      WHERE tc.teacher_id = ?
      ORDER BY c.id
    `).all(req.teacher.id);
  }

  // 获取选中的班级ID
  const { class_id } = req.query;
  let students = [];
  if (class_id) {
    students = db.prepare(`
      SELECT s.*, c.name as class_name,
        (SELECT COUNT(*) FROM practice_records WHERE student_id = s.id) as practice_count,
        (SELECT MAX(total_score) FROM practice_records WHERE student_id = s.id) as highest_score,
        (SELECT ROUND(AVG(total_score),1) FROM practice_records WHERE student_id = s.id) as avg_score
      FROM students s
      JOIN classes c ON s.class_id = c.id
      WHERE s.class_id = ?
      ORDER BY s.student_no
    `).all(class_id);
  }

  res.json({ classes, students });
});

// 单个添加学生
router.post('/api/students', teacherAuth, (req, res) => {
  const { student_no, name, class_id } = req.body;
  if (!student_no || !name || !class_id) {
    return res.status(400).json({ error: '学号、姓名和班级不能为空' });
  }

  // 检查权限：教师只能操作自己任教的班级
  if (req.teacher.role === 'teacher') {
    const tc = db.prepare('SELECT * FROM teacher_classes WHERE teacher_id = ? AND class_id = ?').get(req.teacher.id, class_id);
    if (!tc) {
      return res.status(403).json({ error: '无权操作该班级' });
    }
  }

  const cls = db.prepare('SELECT id FROM classes WHERE id = ?').get(class_id);
  if (!cls) {
    return res.status(400).json({ error: '班级不存在' });
  }

  const existing = db.prepare('SELECT id FROM students WHERE student_no = ? AND class_id = ?').get(student_no, class_id);
  if (existing) {
    return res.status(400).json({ error: '该班级已存在相同学号的学生' });
  }

  const result = db.prepare('INSERT INTO students (student_no, name, class_id) VALUES (?, ?, ?)').run(student_no, name.trim(), class_id);
  const student = db.prepare('SELECT s.*, c.name as class_name FROM students s JOIN classes c ON s.class_id = c.id WHERE s.id = ?').get(result.lastInsertRowid);
  res.json({ ...student, practice_count: 0, highest_score: null });
});

// 下载导入模板
router.get('/api/students/template', teacherAuth, async (req, res) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('学生导入模板');

  sheet.columns = [
    { header: '学号', key: 'student_no', width: 15 },
    { header: '姓名', key: 'name', width: 15 }
  ];

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE0E7FF' }
  };

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename=student_import_template.xlsx');
  await workbook.xlsx.write(res);
  res.end();
});

// 批量Excel导入
router.post('/api/students/import', teacherAuth, upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: '请上传文件' });
  }

  const { class_id } = req.body;
  if (!class_id) {
    return res.status(400).json({ error: '请选择导入班级' });
  }

  // 权限检查
  if (req.teacher.role === 'teacher') {
    const tc = db.prepare('SELECT * FROM teacher_classes WHERE teacher_id = ? AND class_id = ?').get(req.teacher.id, class_id);
    if (!tc) {
      return res.status(403).json({ error: '无权操作该班级' });
    }
  }

  const cls = db.prepare('SELECT id FROM classes WHERE id = ?').get(class_id);
  if (!cls) {
    return res.status(400).json({ error: '班级不存在' });
  }

  try {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(req.file.buffer);
    const sheet = workbook.worksheets[0];
    if (!sheet) {
      return res.status(400).json({ error: '文件中没有工作表' });
    }

    const results = { success: 0, skip: 0, errors: [] };
    const insertStmt = db.prepare('INSERT OR IGNORE INTO students (student_no, name, class_id) VALUES (?, ?, ?)');

    const insertAll = db.transaction((rows) => {
      for (const row of rows) {
        insertStmt.run(row.student_no, row.name, class_id);
      }
    });

    const rows = [];
    let rowIndex = 0;
    sheet.eachRow((row, rowNumber) => {
      rowIndex++;
      if (rowNumber === 1) return;
      const studentNo = row.getCell(1).value;
      const name = row.getCell(2).value;

      if (!studentNo || !name) {
        results.errors.push(`第${rowNumber}行：学号或姓名为空，已跳过`);
        results.skip++;
        return;
      }

      const sno = String(studentNo).trim();
      const sname = String(name).trim();

      if (!sno || !sname) {
        results.errors.push(`第${rowNumber}行：学号或姓名为空，已跳过`);
        results.skip++;
        return;
      }

      const exist = db.prepare('SELECT id FROM students WHERE student_no = ? AND class_id = ?').get(sno, class_id);
      if (exist) {
        results.errors.push(`第${rowNumber}行：学号 ${sno} 已存在，已跳过`);
        results.skip++;
        return;
      }

      rows.push({ student_no: sno, name: sname });
      results.success++;
    });

    if (rows.length > 0) {
      insertAll(rows);
    }

    res.json(results);
  } catch (err) {
    res.status(400).json({ error: '文件解析失败：' + err.message });
  }
});

// 清空学生数据（按班级）
router.delete('/api/students/clear', teacherAuth, (req, res) => {
  const { class_id } = req.query;

  if (class_id) {
    // 权限检查
    if (req.teacher.role === 'teacher') {
      const tc = db.prepare('SELECT * FROM teacher_classes WHERE teacher_id = ? AND class_id = ?').get(req.teacher.id, class_id);
      if (!tc) {
        return res.status(403).json({ error: '无权操作该班级' });
      }
    }
    const count = db.prepare('SELECT COUNT(*) as cnt FROM students WHERE class_id = ?').get(class_id);
    db.prepare('DELETE FROM students WHERE class_id = ?').run(class_id);
    res.json({ success: true, deleted: count.cnt });
  } else {
    // 清空全部（仅管理员）
    if (req.teacher.role !== 'admin') {
      return res.status(403).json({ error: '需要管理员权限' });
    }
    const count = db.prepare('SELECT COUNT(*) as cnt FROM students').get();
    db.prepare('DELETE FROM students').run();
    res.json({ success: true, deleted: count.cnt });
  }
});

// 仪表盘统计数据（保留给教师后台）
router.get('/api/dashboard/stats', teacherAuth, (req, res) => {
  let classes;
  if (req.teacher.role === 'admin') {
    classes = db.prepare(`
      SELECT
        c.id as class_id,
        c.name as class_name,
        (SELECT COUNT(*) FROM students WHERE class_id = c.id) as student_count,
        (SELECT COUNT(DISTINCT pr.student_id) FROM practice_records pr
          JOIN students s ON pr.student_id = s.id
          WHERE s.class_id = c.id) as evaluated_count,
        ROUND((SELECT AVG(pr2.total_score) FROM practice_records pr2
          JOIN students s2 ON pr2.student_id = s2.id
          WHERE s2.class_id = c.id), 1) as avg_score
      FROM classes c
      ORDER BY c.id
    `).all();
  } else {
    classes = db.prepare(`
      SELECT
        c.id as class_id,
        c.name as class_name,
        (SELECT COUNT(*) FROM students WHERE class_id = c.id) as student_count,
        (SELECT COUNT(DISTINCT pr.student_id) FROM practice_records pr
          JOIN students s ON pr.student_id = s.id
          WHERE s.class_id = c.id) as evaluated_count,
        ROUND((SELECT AVG(pr2.total_score) FROM practice_records pr2
          JOIN students s2 ON pr2.student_id = s2.id
          WHERE s2.class_id = c.id), 1) as avg_score
      FROM classes c
      JOIN teacher_classes tc ON c.id = tc.class_id
      WHERE tc.teacher_id = ?
      ORDER BY c.id
    `).all(req.teacher.id);
  }

  // 全局统计
  const global = {
    total_classes: classes.length,
    total_students: classes.reduce((s, c) => s + c.student_count, 0),
    total_evaluated: classes.reduce((s, c) => s + c.evaluated_count, 0),
    overall_avg: null
  };

  let allScores;
  if (req.teacher.role === 'admin') {
    allScores = db.prepare('SELECT total_score FROM practice_records WHERE total_score IS NOT NULL').all();
  } else {
    allScores = db.prepare(`
      SELECT pr.total_score FROM practice_records pr
      JOIN students s ON pr.student_id = s.id
      JOIN teacher_classes tc ON s.class_id = tc.class_id
      WHERE tc.teacher_id = ? AND pr.total_score IS NOT NULL
    `).all(req.teacher.id);
  }
  if (allScores.length > 0) {
    global.overall_avg = Math.round(allScores.reduce((s, r) => s + r.total_score, 0) / allScores.length * 10) / 10;
  }

  res.json({ classes, global });
});

// ========== 导出学生成绩（Excel）==========
router.get('/api/students/export', teacherAuth, async (req, res) => {
  const { class_id } = req.query;
  if (!class_id) {
    return res.status(400).json({ error: '请指定班级' });
  }

  // 权限检查
  if (req.teacher.role === 'teacher') {
    const tc = db.prepare('SELECT * FROM teacher_classes WHERE teacher_id = ? AND class_id = ?')
      .get(req.teacher.id, class_id);
    if (!tc) {
      return res.status(403).json({ error: '无权操作该班级' });
    }
  }

  const cls = db.prepare('SELECT * FROM classes WHERE id = ?').get(class_id);
  if (!cls) {
    return res.status(404).json({ error: '班级不存在' });
  }

  const students = db.prepare(`
    SELECT s.*, c.name as class_name,
      (SELECT COUNT(*) FROM practice_records WHERE student_id = s.id) as practice_count,
      (SELECT MAX(total_score) FROM practice_records WHERE student_id = s.id) as highest_score,
      (SELECT ROUND(AVG(total_score),1) FROM practice_records WHERE student_id = s.id) as avg_score
    FROM students s
    JOIN classes c ON s.class_id = c.id
    WHERE s.class_id = ?
    ORDER BY s.student_no
  `).all(class_id);

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(`${cls.name} 成绩`);

  sheet.columns = [
    { header: '学号', key: 'student_no', width: 15 },
    { header: '姓名', key: 'name', width: 12 },
    { header: '班级', key: 'class_name', width: 15 },
    { header: '练习次数', key: 'practice_count', width: 12 },
    { header: '最高分', key: 'highest_score', width: 10 },
    { header: '平均分', key: 'avg_score', width: 10 }
  ];

  // 表头样式
  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, size: 12 };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0E7FF' } };
  headerRow.alignment = { horizontal: 'center', vertical: 'middle' };

  // 数据行
  students.forEach(s => {
    sheet.addRow({
      student_no: s.student_no,
      name: s.name,
      class_name: s.class_name,
      practice_count: s.practice_count || 0,
      highest_score: s.highest_score != null ? s.highest_score.toFixed(1) : '-',
      avg_score: s.avg_score != null ? s.avg_score : '-'
    });
  });

  // 设置列对齐
  sheet.columns.forEach(col => {
    col.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  const filename = `${cls.name}_成绩_${new Date().toISOString().slice(0,10)}.xlsx`;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
  await workbook.xlsx.write(res);
  res.end();
});

// ========== 清空学生成绩（按班级）==========
router.delete('/api/students/clear-records', teacherAuth, (req, res) => {
  const { class_id } = req.query;
  if (!class_id) {
    return res.status(400).json({ error: '请指定班级' });
  }

  // 权限检查
  if (req.teacher.role === 'teacher') {
    const tc = db.prepare('SELECT * FROM teacher_classes WHERE teacher_id = ? AND class_id = ?')
      .get(req.teacher.id, class_id);
    if (!tc) {
      return res.status(403).json({ error: '无权操作该班级' });
    }
  }

  const count = db.prepare(`
    SELECT COUNT(*) as cnt FROM practice_records
    WHERE student_id IN (SELECT id FROM students WHERE class_id = ?)
  `).get(class_id);

  db.prepare(`
    DELETE FROM practice_records
    WHERE student_id IN (SELECT id FROM students WHERE class_id = ?)
  `).run(class_id);

  res.json({ success: true, deleted: count.cnt });
});

// 删除单个学生（参数路由放最后，避免拦截 /clear、/clear-records 等静态路由）
router.delete('/api/students/:id', teacherAuth, (req, res) => {
  const { id } = req.params;
  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
  if (!student) {
    return res.status(404).json({ error: '学生不存在' });
  }

  // 权限检查
  if (req.teacher.role === 'teacher') {
    const tc = db.prepare('SELECT * FROM teacher_classes WHERE teacher_id = ? AND class_id = ?').get(req.teacher.id, student.class_id);
    if (!tc) {
      return res.status(403).json({ error: '无权操作该班级' });
    }
  }

  db.prepare('DELETE FROM students WHERE id = ?').run(id);
  res.json({ success: true });
});

module.exports = router;
