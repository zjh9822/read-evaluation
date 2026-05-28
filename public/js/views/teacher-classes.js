const TeacherClassesView = {
  async render(container) {
    if (!Auth.isLoggedIn() || Auth.getRole() !== 'teacher') { Router.navigate('/teacher/login'); return; }

    container.innerHTML = `
      <div class="app-layout">
        <nav class="sidebar">
          <div class="sidebar-brand">
            <svg width="28" height="28" viewBox="0 0 48 48" fill="none"><rect width="48" height="48" rx="12" fill="#EEF2FF"/><path d="M24 12L30 18L24 24L18 18L24 12Z" fill="#4F46E5"/></svg>
            <span>教师后台</span>
          </div>
          <a href="/teacher/dashboard" class="nav-item">仪表盘</a>
          <a href="/teacher/classes" class="nav-item active">班级管理</a>
          <a href="/teacher/students" class="nav-item">学生管理</a>
          <a href="/teacher/assessments" class="nav-item">测评管理</a>
          <div class="sidebar-footer">
            <span class="user-tag">${Auth.getUser().username}</span>
            <a href="#" class="nav-item" onclick="TeacherDashboardView.changePassword()">修改密码</a>
            <a href="#" class="nav-item" onclick="Auth.logout()">退出</a>
          </div>
        </nav>
        <main class="main-content">
          <div class="page-header">
            <h2>班级管理</h2>
            <button class="btn-primary" onclick="TeacherClassesView.showAddDialog()">+ 新增班级</button>
          </div>
          <div id="classList" class="data-table-wrap">加载中...</div>
        </main>
      </div>
    `;

    await this.loadList();
    return this;
  },

  async loadList() {
    try {
      const classes = await API.get('/api/classes');
      const listEl = document.getElementById('classList');
      if (classes.length === 0) {
        listEl.innerHTML = '<div class="empty-state">暂无班级，请点击右上角新增</div>';
        return;
      }
      listEl.innerHTML = `
        <table class="data-table">
          <thead><tr><th>ID</th><th>班级名称</th><th>学生人数</th><th>创建时间</th><th>操作</th></tr></thead>
          <tbody>
            ${classes.map(c => `
              <tr>
                <td>${c.id}</td>
                <td>${escHtml(c.name)}</td>
                <td>${c.student_count}</td>
                <td>${c.created_at || '-'}</td>
                <td><button class="btn-danger-sm" onclick="TeacherClassesView.deleteClass(${c.id},'${escHtml(c.name)}')">删除</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    } catch (e) {
      document.getElementById('classList').innerHTML = `<div class="error-msg">加载失败: ${e.message}</div>`;
    }
  },

  async showAddDialog() {
    const name = await App.prompt('请输入班级名称：');
    if (!name || !name.trim()) return;
    try {
      await API.post('/api/classes', { name: name.trim() });
      this.loadList();
    } catch (e) {
      App.alert(e.message);
    }
  },

  async deleteClass(id, name) {
    const ok = await App.confirm(`确定要删除班级「${name}」吗？\n\n这将同时删除该班级的所有学生和练习记录！`);
    if (!ok) return;
    try {
      await API.delete(`/api/classes/${id}`);
      this.loadList();
    } catch (e) {
      App.alert(e.message);
    }
  },

  destroy() {}
};
