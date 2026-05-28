const TeacherStudentsView = {
  selectedClassId: null,
  sortState: null,

  async render(container) {
    if (!Auth.isLoggedIn() || Auth.getRole() !== 'teacher') { Router.navigate('/teacher/login'); return; }

    this.selectedClassId = null;  // 重置以确保持新渲染默认选中第一个班

    container.innerHTML = `
      <div class="app-layout">
        <nav class="sidebar">
          <div class="sidebar-brand">
            <svg width="28" height="28" viewBox="0 0 48 48" fill="none"><rect width="48" height="48" rx="12" fill="#EEF2FF"/><path d="M24 12L30 18L24 24L18 18L24 12Z" fill="#4F46E5"/></svg>
            <span>教师后台</span>
          </div>
          <a href="/teacher/dashboard" class="nav-item">数据仪表盘</a>
          <a href="/teacher/students" class="nav-item active">学生管理</a>
          <a href="/teacher/assessments" class="nav-item">测评管理</a>
          <div class="sidebar-footer">
            <span class="user-tag">${Auth.getUser().username}</span>
            <a href="#" class="nav-item" onclick="TeacherDashboardView.changePassword()">修改密码</a>
            <a href="#" class="nav-item" onclick="Auth.logout()">退出</a>
          </div>
        </nav>
        <main class="main-content">
          <div class="page-header">
            <h2>学生管理</h2>
          </div>
          <div class="two-col-layout">
            <!-- 左栏：班级列表 -->
            <div class="col-left">
              <div class="col-header">
                <h3>任教班级</h3>
              </div>
              <div id="classList" class="class-list">加载中...</div>
            </div>
            <!-- 右栏：学生名单 -->
            <div class="col-right">
              <div id="studentPanel" class="student-panel">
                <div class="empty-hint">👈 请先选择班级</div>
              </div>
            </div>
          </div>
        </main>
      </div>
    `;

    await this.loadClasses();
    // 默认选中第一个班级
    if (!this.selectedClassId) {
      const firstItem = document.querySelector('#classList .class-item');
      if (firstItem) firstItem.click();
    }
    return this;
  },

  // ── 加载班级列表（左栏）──
  async loadClasses() {
    try {
      const classes = await API.get('/api/my-classes');
      const listEl = document.getElementById('classList');
      if (classes.length === 0) {
        listEl.innerHTML = '<div class="empty-state">🏫 暂无班级</div>';
        return;
      }
      listEl.innerHTML = classes.map(c => `
        <div class="class-item ${this.selectedClassId === c.id ? 'active' : ''}" onclick="TeacherStudentsView.selectClass(${c.id}, this)">
          <span class="class-name">🏫 ${escHtml(c.name)}</span>
          <span class="class-count">${c.student_count}人</span>
        </div>
      `).join('');
    } catch (e) {
      document.getElementById('classList').innerHTML = `<div class="error-msg">加载失败: ${e.message}</div>`;
    }
  },

  // ── 选择班级 → 加载右栏学生 ──
  async selectClass(classId, el) {
    this.selectedClassId = classId;
    document.querySelectorAll('.class-item').forEach(i => i.classList.remove('active'));
    if (el) el.classList.add('active');
    await this.loadStudents(classId);
  },

  async loadStudents(classId) {
    const panel = document.getElementById('studentPanel');
    try {
      const data = await API.get(`/api/students?class_id=${classId}`);
      const students = data.students || data;

      if (students.length === 0) {
        const cls = await API.get('/api/classes').then(cs => cs.find(c => c.id === classId));
        panel.innerHTML = `
          <div class="student-toolbar">
            <h3>${escHtml(cls ? cls.name : '')} — 学生名单</h3>
            <div class="toolbar-actions">
              <button class="btn-secondary-sm" onclick="TeacherStudentsView.exportScores(${classId})">📊 导出成绩</button>
              <button class="btn-danger-sm" onclick="TeacherStudentsView.clearScores(${classId})">🗑️ 清空成绩</button>
            </div>
          </div>
          <div class="empty-state">👥 该班级暂无学生</div>
        `;
        return;
      }

      panel.innerHTML = `
        <div class="student-toolbar">
          <h3>${escHtml(students[0].class_name || '')} — 学生名单</h3>
          <div class="toolbar-actions">
            <button class="btn-secondary-sm" onclick="TeacherStudentsView.exportScores(${classId})">📊 导出成绩</button>
            <button class="btn-danger-sm" onclick="TeacherStudentsView.clearScores(${classId})">🗑️ 清空成绩</button>
          </div>
        </div>
        <div class="data-table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th class="sortable" onclick="TeacherStudentsView.sortBy('student_no', ${classId})">学号 ${this.sortIcon('student_no')}</th>
                <th>姓名</th>
                <th>班级</th>
                <th class="sortable" onclick="TeacherStudentsView.sortBy('practice_count', ${classId})">练习次数 ${this.sortIcon('practice_count')}</th>
                <th class="sortable" onclick="TeacherStudentsView.sortBy('highest_score', ${classId})">最高分 ${this.sortIcon('highest_score')}</th>
                <th class="sortable" onclick="TeacherStudentsView.sortBy('avg_score', ${classId})">平均分 ${this.sortIcon('avg_score')}</th>
              </tr>
            </thead>
            <tbody>
              ${students.map(s => `
                <tr>
                  <td>${escHtml(s.student_no)}</td>
                  <td class="bold">${escHtml(s.name)}</td>
                  <td>${escHtml(s.class_name)}</td>
                  <td>${s.practice_count || 0}</td>
                  <td style="color:${this.scoreColor(s.highest_score)}">${s.highest_score != null ? s.highest_score.toFixed(1) : '-'}</td>
                  <td style="color:${this.scoreColor(s.avg_score)}">${s.avg_score != null ? s.avg_score.toFixed(1) : '-'}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    } catch (e) {
      panel.innerHTML = `<div class="error-msg">加载失败: ${e.message}</div>`;
    }
  },

  sortIcon(key) {
    if (!this.sortState || this.sortState.key !== key) return '⇅';
    return this.sortState.dir === 'asc' ? '▲' : '▼';
  },

  scoreColor(score) {
    if (score == null) return '#999';
    if (score >= 90) return '#10B981';
    if (score >= 75) return '#4F46E5';
    if (score >= 60) return '#F59E0B';
    return '#EF4444';
  },

  // ── 排序（前端）──
  async sortBy(key, classId) {
    if (!this.sortState) this.sortState = {};
    if (this.sortState.key === key) {
      this.sortState.dir = this.sortState.dir === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortState = { key, dir: 'desc' };
    }
    const tbody = document.querySelector('.student-panel table tbody');
    if (!tbody) return;
    const rows = Array.from(tbody.rows);
    const idxMap = { student_no: 0, practice_count: 3, highest_score: 4, avg_score: 5 };
    const idx = idxMap[key] || 0;
    rows.sort((a, b) => {
      let va = a.cells[idx].innerText;
      let vb = b.cells[idx].innerText;
      if (key === 'student_no') { va = va; vb = vb; }
      else { va = parseFloat(va) || 0; vb = parseFloat(vb) || 0; }
      return this.sortState.dir === 'asc' ? (va > vb ? 1 : -1) : (va < vb ? 1 : -1);
    });
    rows.forEach(r => tbody.appendChild(r));
  },

  async clearScores(classId) {
    const ok = await App.confirm('⚠️ 确定清空该班级所有学生的练习成绩吗？此操作不可恢复！');
    if (!ok) return;
    try {
      const result = await API.delete(`/api/students/clear-records?class_id=${classId}`);
      App.alert(`已清空 ${result.deleted} 条练习记录`);
      this.loadStudents(classId);
    } catch (e) { App.alert(e.message); }
  },

  async exportScores(classId) {
    try {
      // 获取班级名称作为文件名
      const classes = await API.get(`/api/students?class_id=${classId}`);
      const clsName = classes.classes?.find(c => c.id == classId)?.name || '班级';
      const filename = `${clsName}_成绩.xlsx`;
      await API.download(`/api/students/export?class_id=${classId}`, filename);
    } catch (e) { App.alert('导出失败: ' + e.message); }
  },

  async clearClass(classId) {
    const ok = await App.confirm('⚠️ 确定清空该班级学生数据吗？此操作不可恢复！');
    if (!ok) return;
    try {
      await API.delete(`/api/students/clear?class_id=${classId}`);
      this.loadStudents(classId);
    } catch (e) { App.alert(e.message); }
  },

  async downloadTemplate() {
    App.alert('导出功能待实现');
  },

  destroy() {}
};
