const TeacherAssessmentsView = {
  async render(container) {
    if (!Auth.isLoggedIn() || Auth.getRole() !== 'teacher') { Router.navigate('/teacher/login'); return; }

    container.innerHTML = `
      <div class="app-layout">
        <nav class="sidebar">
          <div class="sidebar-brand">
            <svg width="28" height="28" viewBox="0 0 48 48" fill="none"><rect width="48" height="48" rx="12" fill="#EEF2FF"/><path d="M24 12L30 18L24 24L18 18L24 12Z" fill="#4F46E5"/></svg>
            <span>教师后台</span>
          </div>
          <a href="/teacher/dashboard" class="nav-item">数据仪表盘</a>
          <a href="/teacher/students" class="nav-item">学生管理</a>
          <a href="/teacher/assessments" class="nav-item active">测评管理</a>
          <div class="sidebar-footer">
            <span class="user-tag">${Auth.getUser().username}</span>
            <a href="#" class="nav-item" onclick="TeacherDashboardView.changePassword()">修改密码</a>
            <a href="#" class="nav-item" onclick="Auth.logout()">退出</a>
          </div>
        </nav>
        <main class="main-content">
          <div class="page-header">
            <h2>测评管理</h2>
            <button class="btn-primary" onclick="TeacherAssessmentsView.showEditDialog(null)">+ 发布任务</button>
          </div>
          <div id="assessmentList" class="data-table-wrap">加载中...</div>
        </main>
      </div>
    `;

    await this.loadList();
    return this;
  },

  async loadList() {
    try {
      const assessments = await API.get('/api/assessments');
      const listEl = document.getElementById('assessmentList');
      if (assessments.length === 0) {
        listEl.innerHTML = '<div class="empty-state">暂无测评，点击右上角发布任务</div>';
        return;
      }
      listEl.innerHTML = `
        <table class="data-table">
          <thead><tr><th>标题</th><th>适用班级</th><th>创建时间</th><th>操作</th></tr></thead>
          <tbody>
            ${assessments.map(a => `
              <tr>
                <td>${escHtml(a.title)}</td>
                <td>${a.class_name || '全年级'}</td>
                <td>${a.created_at || '-'}</td>
                <td>
                  <button class="btn-secondary-sm" onclick="TeacherAssessmentsView.showEditDialog(${a.id})">编辑</button>
                  <button class="btn-danger-sm" onclick="TeacherAssessmentsView.deleteAssessment(${a.id}, '${escHtml(a.title)}')">删除</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    } catch (e) {
      document.getElementById('assessmentList').innerHTML = `<div class="error-msg">加载失败: ${e.message}</div>`;
    }
  },

  async showEditDialog(assessmentId) {
    const isNew = !assessmentId;
    let assessment = null;
    let classes = [];

    try {
      classes = await API.get('/api/my-classes');
      if (!isNew) {
        assessment = await API.get(`/api/assessments/${assessmentId}`);
      }
    } catch (e) {
      App.alert('加载失败: ' + e.message);
      return;
    }

    const id = 'asmnt-modal-' + Date.now();
    // 编辑时取已有文本内容（合并所有类别）
    let existingText = '';
    if (assessment && assessment.items) {
      const allTexts = [];
      ['read_sentence','read_chapter','read_word'].forEach(cat => {
        const items = assessment.items[cat] || [];
        items.forEach(it => {
          const c = (it && typeof it === 'object') ? it.content : it;
          if (c) allTexts.push(typeof c === 'string' ? c : String(c));
        });
      });
      existingText = allTexts.join('\n');
    }

    const existingClassIds = assessment && assessment.class_ids ? assessment.class_ids : [];

    const html = `
      <div class="modal-overlay" id="${id}">
        <div class="modal" style="max-width:700px">
          <div class="modal-header">
            <h3>${isNew ? '发布任务' : '编辑测评'}</h3>
            <button onclick="document.getElementById('${id}').remove()">&times;</button>
          </div>
          <div class="modal-body" style="max-height:70vh; overflow-y:auto;">
            <div class="form-group"><label>测评标题</label>
              <input id="${id}-title" value="${isNew ? '' : escHtml(assessment.title)}" placeholder="请输入测评标题">
            </div>
            <div class="form-group"><label>适用班级（不选=全年级）</label>
              <div class="checkbox-group-3col" id="${id}-class-checkboxes">
                ${classes.map(c => `
                  <label class="checkbox-item">
                    <span class="checkbox-label">${escHtml(c.name)}</span>
                    <input type="checkbox" value="${c.id}" ${existingClassIds.includes(c.id) ? 'checked' : ''}>
                  </label>
                `).join('')}
              </div>
            </div>

            <div class="form-group"><label>任务文本</label>
              <textarea id="${id}-task-text" class="item-content" rows="10" placeholder="请输入朗读任务文本">${escHtml(existingText)}</textarea>
            </div>

            <div id="${id}-error" class="form-error" style="display:none"></div>
          </div>
          <div class="modal-footer">
            <button class="btn-secondary" onclick="document.getElementById('${id}').remove()">取消</button>
            <button class="btn-primary" id="${id}-save">保存</button>
          </div>
        </div>
      </div>
    `;
    document.body.insertAdjacentHTML('beforeend', html);
    TeacherAssessmentsView._lastModalId = id;
    document.getElementById(`${id}-save`).addEventListener('click', () => this.saveAssessment(id, assessmentId));
  },

  async saveAssessment(modalId, assessmentId) {
    const title = document.getElementById(`${modalId}-title`).value.trim();
    const errEl = document.getElementById(`${modalId}-error`);

    if (!title) { errEl.textContent = '请输入测评标题'; errEl.style.display = 'block'; return; }

    const taskText = document.getElementById(`${modalId}-task-text`).value.trim();
    if (!taskText) { errEl.textContent = '请输入任务文本'; errEl.style.display = 'block'; return; }

    // 收集选中的班级 ID
    const checkedBoxes = document.querySelectorAll(`#${modalId}-class-checkboxes input[type="checkbox"]:checked`);
    const class_ids = Array.from(checkedBoxes).map(cb => parseInt(cb.value));

    const body = { title, class_ids, task_text: taskText };

    try {
      if (!assessmentId) {
        await API.post('/api/assessments', body);
      } else {
        await API.put(`/api/assessments/${assessmentId}`, body);
      }
      document.getElementById(modalId).remove();
      this.loadList();
    } catch (e) {
      errEl.textContent = e.message;
      errEl.style.display = 'block';
    }
  },

  async deleteAssessment(id, title) {
    const ok = await App.confirm(`确定删除测评「${title}」吗？`);
    if (!ok) return;
    try { await API.delete(`/api/assessments/${id}`); this.loadList(); } catch (e) { App.alert(e.message); }
  },

  destroy() {}
};
