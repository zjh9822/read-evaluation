const AdminDashboardView = {
  async render(container) {
    if (!Auth.isLoggedIn() || Auth.getRole() !== 'admin') {
      Router.navigate('/teacher/login');
      return;
    }

    container.innerHTML = `
      <div class="app-layout">
        <nav class="sidebar">
          <div class="sidebar-brand">
            <svg width="28" height="28" viewBox="0 0 48 48" fill="none"><rect width="48" height="48" rx="12" fill="#EEF2FF"/><path d="M24 12L30 18L24 24L18 18L24 12Z" fill="#4F46E5"/></svg>
            <span>管理后台</span>
          </div>
          <a href="/admin/dashboard" class="nav-item active">教师管理</a>
          <a href="/admin/students" class="nav-item">学生管理</a>
          <div class="sidebar-footer">
            <span class="user-tag">${Auth.getUser().username}（管理员）</span>
            <a href="#" class="nav-item" onclick="AdminDashboardView.changePassword()">修改密码</a>
            <a href="#" class="nav-item" onclick="Auth.logout()">退出</a>
          </div>
        </nav>
        <main class="main-content">
          <div class="page-header">
            <h2>教师管理</h2>
            <button class="btn-primary" onclick="AdminTeachersView.showAddDialog()">+ 添加教师</button>
          </div>
          <div id="teacherList" class="data-table-wrap">加载中...</div>
        </main>
      </div>
    `;

    await this.loadList();
    return this;
  },

  async loadList() {
    try {
      const teachers = await API.get('/api/teachers');
      const listEl = document.getElementById('teacherList');
      if (teachers.length === 0) {
        listEl.innerHTML = '<div class="empty-state">暂无教师，请点击右上角添加</div>';
        return;
      }
      listEl.innerHTML = `
        <table class="data-table">
          <thead><tr><th>ID</th><th>用户名</th><th>任教班级</th><th>创建时间</th><th>操作</th></tr></thead>
          <tbody>
            ${teachers.map(t => `
              <tr>
                <td>${t.id}</td>
                <td>${escHtml(t.username)}</td>
                <td>${t.class_names && t.class_names.length > 0 ? escHtml(t.class_names.join(', ')) : '<span class="text-muted">未分配</span>'}</td>
                <td>${t.created_at || '-'}</td>
                <td class="actions">
                  <button class="btn-secondary-sm" onclick="AdminTeachersView.editTeacher(${t.id}, '${escHtml(t.username)}')">编辑</button>
                  <button class="btn-danger-sm" onclick="AdminTeachersView.deleteTeacher(${t.id}, '${escHtml(t.username)}')">删除</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    } catch (e) {
      document.getElementById('teacherList').innerHTML = `<div class="error-msg">加载失败: ${e.message}</div>`;
    }
  },

  async changePassword() {
    const id = 'cpw-modal-' + Date.now();
    const html = `
      <div class="modal-overlay" id="${id}">
        <div class="modal" style="max-width:400px">
          <div class="modal-header"><h3>修改密码</h3><button onclick="document.getElementById('${id}').remove()">&times;</button></div>
          <div class="modal-body">
            <div class="form-group"><label>旧密码</label><input type="password" id="${id}-old" placeholder="请输入旧密码"></div>
            <div class="form-group"><label>新密码</label><input type="password" id="${id}-new" placeholder="至少6位"></div>
            <div class="form-group"><label>确认新密码</label><input type="password" id="${id}-confirm" placeholder="再次输入新密码"></div>
            <div id="${id}-error" class="form-error" style="display:none"></div>
          </div>
          <div class="modal-footer">
            <button class="btn-secondary" onclick="document.getElementById('${id}').remove()">取消</button>
            <button class="btn-primary" id="${id}-ok">确定</button>
          </div>
        </div>
      </div>
    `;
    document.body.insertAdjacentHTML('beforeend', html);

    document.getElementById(`${id}-ok`).addEventListener('click', async () => {
      const oldPw = document.getElementById(`${id}-old`).value;
      const newPw = document.getElementById(`${id}-new`).value;
      const confirmPw = document.getElementById(`${id}-confirm`).value;
      const errEl = document.getElementById(`${id}-error`);

      if (!oldPw || !newPw || !confirmPw) {
        errEl.textContent = '请填写所有字段'; errEl.style.display = 'block'; return;
      }
      if (newPw !== confirmPw) {
        errEl.textContent = '两次新密码不一致'; errEl.style.display = 'block'; return;
      }
      if (newPw.length < 6) {
        errEl.textContent = '新密码至少6位'; errEl.style.display = 'block'; return;
      }

      try {
        await API.put('/api/teacher/password', { oldPassword: oldPw, newPassword: newPw });
        document.getElementById(id).remove();
        App.alert('密码修改成功，请重新登录');
        Auth.clearSession();
        Router.navigate('/teacher/login');
      } catch (e) {
        errEl.textContent = e.message;
        errEl.style.display = 'block';
      }
    });
  },

  destroy() {}
};
