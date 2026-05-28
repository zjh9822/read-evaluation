const AdminTeachersView = {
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
                <td>${t.class_names && t.class_names.length > 0 ? t.class_names.map(n => `<span class="tag">${escHtml(n)}</span>`).join(' ') : '<span class="text-muted">未分配</span>'}</td>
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

  // 添加教师弹窗
  async showAddDialog() {
    const classes = await API.get('/api/all-classes');
    const id = 'teacher-modal-' + Date.now();
    const html = `
      <div class="modal-overlay" id="${id}">
        <div class="modal" style="max-width:640px">
          <div class="modal-header"><h3>添加教师</h3><button onclick="document.getElementById('${id}').remove()">&times;</button></div>
          <div class="modal-body">
            <div class="form-group"><label>用户名</label><input id="${id}-user" placeholder="请输入用户名"></div>
            <div class="form-group"><label>密码</label><input type="password" id="${id}-pw" placeholder="至少6位"></div>
            <div class="form-group"><label>任教班级（可多选）</label>
              <div class="checkbox-group checkbox-group-3col" id="${id}-classes">
                ${this._buildClassColumns(classes, id)}
              </div>
            </div>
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
    document.getElementById(`${id}-ok`).addEventListener('click', () => this.saveTeacher(id, null));
  },

  // 编辑教师弹窗（重置密码 + 修改任教班级）
  async editTeacher(tid, tname) {
    const [classes, teacherData] = await Promise.all([
      API.get('/api/all-classes'),
      API.get(`/api/teachers/${tid}`).catch(() => null)
    ]);
    // 获取该教师当前任教的班级
    const teacherClasses = (teacherData && teacherData.class_ids) ? teacherData.class_ids : [];

    const id = 'teacher-modal-' + Date.now();
    const html = `
      <div class="modal-overlay" id="${id}">
        <div class="modal" style="max-width:640px">
          <div class="modal-header"><h3>编辑教师 — ${escHtml(tname)}</h3><button onclick="document.getElementById('${id}').remove()">&times;</button></div>
          <div class="modal-body">
            <div class="form-group"><label>用户名</label><input id="${id}-user" value="${escHtml(tname)}"></div>
            <div class="form-group"><label>重置密码（留空则不修改）</label><input type="password" id="${id}-pw" placeholder="至少6位"></div>
            <div class="form-group"><label>任教班级（可多选）</label>
              <div class="checkbox-group checkbox-group-3col" id="${id}-classes">
                ${this._buildClassColumns(classes, id, teacherClasses)}
              </div>
            </div>
            <div id="${id}-error" class="form-error" style="display:none"></div>
          </div>
          <div class="modal-footer">
            <button class="btn-secondary" onclick="document.getElementById('${id}').remove()">取消</button>
            <button class="btn-primary" id="${id}-ok">保存</button>
          </div>
        </div>
      </div>
    `;
    document.body.insertAdjacentHTML('beforeend', html);
    document.getElementById(`${id}-ok`).addEventListener('click', () => this.saveTeacher(id, tid));
  },

  async saveTeacher(modalId, teacherId) {
    const pw = document.getElementById(`${modalId}-pw`).value;
    const errEl = document.getElementById(`${modalId}-error`);
    const classCheckboxes = document.querySelectorAll(`#${modalId}-classes input[type=checkbox]`);
    const classIds = Array.from(classCheckboxes).filter(cb => cb.checked).map(cb => parseInt(cb.value));

    if (teacherId === null) {
      // 新增
      const username = document.getElementById(`${modalId}-user`).value.trim();
      if (!username || !pw) { errEl.textContent = '请填写用户名和密码'; errEl.style.display = 'block'; return; }
      if (pw.length < 6) { errEl.textContent = '密码至少6位'; errEl.style.display = 'block'; return; }
      try {
        await API.post('/api/teachers', { username, password: pw, class_ids: classIds });
        document.getElementById(modalId).remove();
        this.loadList();
      } catch (e) {
        errEl.textContent = e.message; errEl.style.display = 'block';
      }
    } else {
      // 编辑
      const username = document.getElementById(`${modalId}-user`).value.trim();
      if (!username) { errEl.textContent = '用户名不能为空'; errEl.style.display = 'block'; return; }
      if (pw && pw.length < 6) { errEl.textContent = '新密码至少6位'; errEl.style.display = 'block'; return; }
      try {
        await API.put(`/api/teachers/${teacherId}`, { username, password: pw || undefined, class_ids: classIds });
        document.getElementById(modalId).remove();
        this.loadList();
      } catch (e) {
        errEl.textContent = e.message; errEl.style.display = 'block';
      }
    }
  },

  async deleteTeacher(id, name) {
    const ok = await App.confirm(`确定要删除教师「${name}」吗？`);
    if (!ok) return;
    try {
      await API.delete(`/api/teachers/${id}`);
      this.loadList();
    } catch (e) {
      App.alert(e.message);
    }
  },

  // ── 班级按年级分三列 ──
  _buildClassColumns(classes, modalId, checkedIds = []) {
    const grade1 = classes.filter(c => c.name.startsWith('初一'));
    const grade2 = classes.filter(c => c.name.startsWith('初二'));
    const grade3 = classes.filter(c => c.name.startsWith('初三'));
    const other  = classes.filter(c => !c.name.startsWith('初一') && !c.name.startsWith('初二') && !c.name.startsWith('初三'));

    const buildCol = (title, list) => `
      <div class="class-col">
        <div class="class-col-title">${title}</div>
        ${list.length === 0 ? '<div class="text-muted" style="font-size:13px;padding:4px 0">无</div>' :
          list.map(c => `
            <label class="checkbox-item"><span class="checkbox-label">${escHtml(c.name)}</span><input type="checkbox" value="${c.id}" ${checkedIds.includes(c.id) ? 'checked' : ''}></label>
          `).join('')}
      </div>`;

    return buildCol('初一年级', grade1) + buildCol('初二年级', grade2) + buildCol('初三年级', grade3) + (other.length > 0 ? buildCol('其他', other) : '');
  },

  destroy() {}
};
