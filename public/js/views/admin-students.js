const AdminStudentsView = {
  selectedClassId: null,

  async render(container) {
    if (!Auth.isLoggedIn() || Auth.getRole() !== 'admin') {
      Router.navigate('/teacher/login');
      return;
    }

    this.selectedClassId = null;  // 重置以确保每次渲染默认选中第一个班

    container.innerHTML = `
      <div class="app-layout">
        <nav class="sidebar">
          <div class="sidebar-brand">
            <svg width="28" height="28" viewBox="0 0 48 48" fill="none"><rect width="48" height="48" rx="12" fill="#EEF2FF"/><path d="M24 12L30 18L24 24L18 18L24 12Z" fill="#4F46E5"/></svg>
            <span>管理后台</span>
          </div>
          <a href="/admin/dashboard" class="nav-item">教师管理</a>
          <a href="/admin/students" class="nav-item active">学生管理</a>
          <div class="sidebar-footer">
            <span class="user-tag">${Auth.getUser().username}（管理员）</span>
            <a href="#" class="nav-item" onclick="AdminDashboardView.changePassword()">修改密码</a>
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
                <h3>班级列表</h3>
                <button class="btn-primary-sm" onclick="AdminStudentsView.showAddClass()">➕ 新建</button>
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
      const classes = await API.get('/api/classes');
      const listEl = document.getElementById('classList');
      if (classes.length === 0) {
        listEl.innerHTML = '<div class="empty-state">🏫 暂无班级</div>';
        return;
      }
      listEl.innerHTML = classes.map(c => `
        <div class="class-item ${this.selectedClassId === c.id ? 'active' : ''}" onclick="AdminStudentsView.selectClass(${c.id}, this)">
          <span class="class-name">🏫 ${escHtml(c.name)}</span>
          <span class="class-count">${c.student_count}人</span>
          <button class="btn-danger-xs" onclick="event.stopPropagation(); AdminStudentsView.deleteClass(${c.id}, '${escHtml(c.name)}')">×</button>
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
      const students = data.students || data; // 兼容两种返回格式

      if (students.length === 0) {
        const cls = await API.get('/api/classes').then(cs => cs.find(c => c.id === classId));
        panel.innerHTML = `
          <div class="student-toolbar">
            <h3>${escHtml(cls ? cls.name : '')} — 学生名单</h3>
            <div class="toolbar-actions">
              <button class="btn-secondary-sm" onclick="AdminStudentsView.exportScores(${classId})">📊 导出成绩</button>
              <button class="btn-danger-sm" onclick="AdminStudentsView.clearScores(${classId})">🗑️ 清空成绩</button>
              <button class="btn-secondary-sm" onclick="AdminStudentsView.downloadImportTemplate()">⬇ 下载模板</button>
              <button class="btn-secondary-sm" onclick="document.getElementById('importFile').click()">📥 导入Excel</button>
              <input type="file" id="importFile" accept=".xlsx,.xls" style="display:none" onchange="AdminStudentsView.handleImport(event, ${classId})">
              <button class="btn-primary-sm" onclick="AdminStudentsView.showAddStudent(${classId})">➕ 添加学生</button>
            </div>
          </div>
          <div class="empty-state">👥 该班级暂无学生<br>请导入Excel或手动添加</div>
        `;
        return;
      }

      // 排序状态
      const sort = this.sortState || {};
      const sortIcon = (key) => {
        if (sort.key !== key) return '⇅';
        return sort.dir === 'asc' ? '▲' : '▼';
      };

      panel.innerHTML = `
        <div class="student-toolbar">
          <h3>${escHtml(students[0].class_name || '')} — 学生名单</h3>
          <div class="toolbar-actions">
            <button class="btn-secondary-sm" onclick="AdminStudentsView.exportScores(${classId})">📊 导出成绩</button>
            <button class="btn-danger-sm" onclick="AdminStudentsView.clearScores(${classId})">🗑️ 清空成绩</button>
            <button class="btn-secondary-sm" onclick="AdminStudentsView.downloadImportTemplate()">⬇ 下载模板</button>
            <button class="btn-secondary-sm" onclick="document.getElementById('importFile').click()">📥 导入Excel</button>
            <input type="file" id="importFile" accept=".xlsx,.xls" style="display:none" onchange="AdminStudentsView.handleImport(event, ${classId})">
            <button class="btn-primary-sm" onclick="AdminStudentsView.showAddStudent(${classId})">➕ 添加学生</button>
          </div>
        </div>
        <div class="data-table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th class="sortable" onclick="AdminStudentsView.sortBy('student_no', ${classId})">学号 ${sortIcon('student_no')}</th>
                <th>姓名</th>
                <th>班级</th>
                <th class="sortable" onclick="AdminStudentsView.sortBy('practice_count', ${classId})">练习次数 ${sortIcon('practice_count')}</th>
                <th class="sortable" onclick="AdminStudentsView.sortBy('highest_score', ${classId})">平均分 ${sortIcon('highest_score')}</th>
                <th>操作</th>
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
                  <td><button class="btn-danger-sm" onclick="AdminStudentsView.deleteStudent(${s.id}, '${escHtml(s.name)}')">🗑 删除</button></td>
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

  scoreColor(score) {
    if (score == null) return '#999';
    if (score >= 90) return '#10B981';
    if (score >= 75) return '#4F46E5';
    if (score >= 60) return '#F59E0B';
    return '#EF4444';
  },

  // ── 排序 ──
  async sortBy(key, classId) {
    if (!this.sortState) this.sortState = {};
    if (this.sortState.key === key) {
      this.sortState.dir = this.sortState.dir === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortState = { key, dir: 'desc' };
    }
    // 前端排序
    const tbody = document.querySelector('.student-panel table tbody');
    if (!tbody) return;
    const rows = Array.from(tbody.rows);
    rows.sort((a, b) => {
      let va = a.cells[getIdx(key)].innerText;
      let vb = b.cells[getIdx(key)].innerText;
      if (key === 'student_no') { va = va; vb = vb; }
      else { va = parseFloat(va) || 0; vb = parseFloat(vb) || 0; }
      return this.sortState.dir === 'asc' ? (va > vb ? 1 : -1) : (va < vb ? 1 : -1);
    });
    rows.forEach(r => tbody.appendChild(r));

    function getIdx(k) {
      if (k === 'student_no') return 0;
      if (k === 'practice_count') return 3;
      if (k === 'highest_score') return 4;
      return 0;
    }
  },

  // ── 班级 CRUD ──
  async showAddClass() {
    const name = (await App.prompt('请输入班级名称：'))?.trim();
    if (!name) return;
    try {
      await API.post('/api/classes', { name: name.trim() });
      this.loadClasses();
    } catch (e) { App.alert(e.message); }
  },

  async deleteClass(id, name) {
    const ok = await App.confirm(`确定要删除班级「${name}」吗？\n\n这将同时删除该班级的所有学生和练习记录！`);
    if (!ok) return;
    try {
      await API.delete(`/api/classes/${id}`);
      if (this.selectedClassId === id) this.selectedClassId = null;
      this.loadClasses();
      const panel = document.getElementById('studentPanel');
      if (panel) panel.innerHTML = '<div class="empty-hint">👈 请先选择班级</div>';
    } catch (e) { App.alert(e.message); }
  },

  // ── 学生 CRUD ──
  async showAddStudent(classId) {
    const html = `
      <div class="modal-overlay" id="addStudentModal">
        <div class="modal">
          <div class="modal-header"><h3>添加学生</h3><button onclick="document.getElementById('addStudentModal').remove()">&times;</button></div>
          <div class="modal-body">
            <div class="form-group"><label>学号</label><input id="addNo" placeholder="请输入学号"></div>
            <div class="form-group"><label>姓名</label><input id="addName" placeholder="请输入姓名"></div>
            <div id="addError" class="form-error" style="display:none"></div>
          </div>
          <div class="modal-footer">
            <button class="btn-secondary" onclick="document.getElementById('addStudentModal').remove()">取消</button>
            <button class="btn-primary" onclick="AdminStudentsView.doAdd(${classId})">确定</button>
          </div>
        </div>
      </div>
    `;
    document.body.insertAdjacentHTML('beforeend', html);
  },

  async doAdd(classId) {
    const no = document.getElementById('addNo').value.trim();
    const name = document.getElementById('addName').value.trim();
    const errEl = document.getElementById('addError');
    if (!no || !name) { errEl.textContent = '请填写所有字段'; errEl.style.display = 'block'; return; }
    try {
        await API.post('/api/students', { student_no: no, name, class_id: parseInt(classId) });
        document.getElementById('addStudentModal').remove();
        this.loadStudents(classId);
        this.loadClasses(); // 刷新人数
      } catch (e) {
        errEl.textContent = e.message; errEl.style.display = 'block';
      }
  },

  async deleteStudent(id, name) {
    const ok = await App.confirm(`确定删除学生「${name}」吗？`);
    if (!ok) return;
    try {
      await API.delete(`/api/students/${id}`);
      this.loadStudents(this.selectedClassId);
      this.loadClasses();
    } catch (e) { App.alert(e.message); }
  },

  async handleImport(event, classId) {
    const file = event.target.files[0];
    if (!file) return;
    const formData = new FormData();
    formData.append('file', file);
    formData.append('class_id', classId);
    try {
      const result = await API.upload('/api/students/import', formData);
      let msg = `导入完成！成功: ${result.success} 条`;
      if (result.skip > 0) msg += `，跳过: ${result.skip} 条`;
      if (result.errors.length > 0) msg += '\n\n详情:\n' + result.errors.slice(0, 10).join('\n');
      App.alert(msg);
      this.loadStudents(classId);
      this.loadClasses();
    } catch (e) { App.alert('导入失败: ' + e.message); }
    event.target.value = '';
  },

  async downloadImportTemplate() {
    try { await API.download('/api/students/template', '学生导入模板.xlsx'); } catch (e) { App.alert(e.message); }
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
    App.alert('请在具体班级的学生列表中查看，导出功能待实现');
  },

  destroy() {}
};
