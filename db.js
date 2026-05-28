const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'app.db');
const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function initDB() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS teachers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'teacher' CHECK(role IN ('admin','teacher')),
      created_at TEXT DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS teacher_classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      UNIQUE(teacher_id, class_id)
    );

    CREATE TABLE IF NOT EXISTS classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      created_at TEXT DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_no TEXT NOT NULL,
      name TEXT NOT NULL,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      created_at TEXT DEFAULT (datetime('now','localtime')),
      UNIQUE(student_no, class_id)
    );

    CREATE TABLE IF NOT EXISTS assessments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      created_at TEXT DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS assessment_classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      UNIQUE(assessment_id, class_id)
    );

    CREATE TABLE IF NOT EXISTS assessment_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
      category TEXT NOT NULL CHECK(category IN ('read_sentence','read_chapter','read_word')),
      sort_order INTEGER NOT NULL DEFAULT 0,
      content TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS practice_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES assessment_items(id) ON DELETE CASCADE,
      total_score REAL,
      accuracy_score REAL,
      fluency_score REAL,
      standard_score REAL,
      integrity_score REAL,
      is_rejected INTEGER DEFAULT 0,
      details_json TEXT,
      created_at TEXT DEFAULT (datetime('now','localtime'))
    );

    CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id);
    CREATE INDEX IF NOT EXISTS idx_students_no_name ON students(student_no, name);
    CREATE INDEX IF NOT EXISTS idx_assessments_class ON assessments(class_id);
    CREATE INDEX IF NOT EXISTS idx_assessment_items_assessment ON assessment_items(assessment_id);
    CREATE INDEX IF NOT EXISTS idx_practice_student ON practice_records(student_id);
    CREATE INDEX IF NOT EXISTS idx_practice_item ON practice_records(item_id);
    CREATE INDEX IF NOT EXISTS idx_practice_created ON practice_records(created_at);
    CREATE INDEX IF NOT EXISTS idx_teacher_classes_teacher ON teacher_classes(teacher_id);
    CREATE INDEX IF NOT EXISTS idx_teacher_classes_class ON teacher_classes(class_id);
    CREATE INDEX IF NOT EXISTS idx_assessment_classes_assessment ON assessment_classes(assessment_id);
    CREATE INDEX IF NOT EXISTS idx_assessment_classes_class ON assessment_classes(class_id);
  `);

  // 数据迁移：如果 teachers 表没有 role 列，先添加
  try {
    db.prepare("ALTER TABLE teachers ADD COLUMN role TEXT NOT NULL DEFAULT 'teacher' CHECK(role IN ('admin','teacher'))").run();
  } catch (e) {
    // 列已存在
  }

  // 数据迁移：如果 assessments 表没有 created_by 列，先添加
  try {
    db.prepare("ALTER TABLE assessments ADD COLUMN created_by INTEGER REFERENCES teachers(id) ON DELETE SET NULL").run();
  } catch (e) {}

  // 数据迁移：如果 assessment_classes 表是新创建的，从 assessments.class_id 迁移数据
  const acCount = db.prepare('SELECT COUNT(*) as cnt FROM assessment_classes').get();
  if (acCount.cnt === 0) {
    const assessmentsWithClass = db.prepare('SELECT id, class_id FROM assessments WHERE class_id IS NOT NULL').all();
    const insert = db.prepare('INSERT OR IGNORE INTO assessment_classes (assessment_id, class_id) VALUES (?, ?)');
    const migrateMany = db.transaction((rows) => {
      for (const r of rows) insert.run(r.id, r.class_id);
    });
    migrateMany(assessmentsWithClass);
    if (assessmentsWithClass.length > 0) {
      console.log(`[DB] 已迁移 ${assessmentsWithClass.length} 条测评→班级关联数据`);
    }
  }

  // 确保至少有一个管理员账号
  const count = db.prepare('SELECT COUNT(*) as cnt FROM teachers WHERE role = ?').get('admin');
  if (count.cnt === 0) {
    const passwordHash = require('bcryptjs').hashSync('admin123', 10);
    db.prepare("INSERT INTO teachers (username, password_hash, role) VALUES (?, ?, 'admin')").run('admin', passwordHash);
    console.log('[DB] 已创建默认管理员账号: admin / admin123');
  }
}

initDB();

module.exports = db;
