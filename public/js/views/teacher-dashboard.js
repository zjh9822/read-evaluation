const TeacherDashboardView = {
  async render(container) {
    if (!Auth.isLoggedIn() || Auth.getRole() !== 'teacher') {
      Router.navigate('/teacher/login');
      return;
    }

    try {
      const [classes, stats] = await Promise.all([
        API.get('/api/my-classes'),
        API.get('/api/dashboard/stats')
      ]);

      container.innerHTML = `
        <div class="app-layout">
          <nav class="sidebar">
            <div class="sidebar-brand">
              <svg width="28" height="28" viewBox="0 0 48 48" fill="none"><rect width="48" height="48" rx="12" fill="#EEF2FF"/><path d="M24 12L30 18L24 24L18 18L24 12Z" fill="#4F46E5"/></svg>
              <span>教师后台</span>
            </div>
            <a href="/teacher/dashboard" class="nav-item active">数据仪表盘</a>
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
              <h2>数据仪表盘</h2>
            </div>

            <!-- 全局统计卡片 -->
            <div class="stats-grid">
              <div class="stat-card">
                <div class="stat-icon c-blue">🏫</div>
                <div class="stat-info">
                  <div class="stat-value">${classes.length}</div>
                  <div class="stat-label">任教班级数</div>
                </div>
              </div>
              <div class="stat-card">
                <div class="stat-icon c-green">👨‍🎓</div>
                <div class="stat-info">
                  <div class="stat-value">${stats.global.total_students || 0}</div>
                  <div class="stat-label">学生总数</div>
                </div>
              </div>
              <div class="stat-card">
                <div class="stat-icon c-purple">📝</div>
                <div class="stat-info">
                  <div class="stat-value">${stats.global.total_evaluated || 0}</div>
                  <div class="stat-label">已测评人数</div>
                </div>
              </div>
              <div class="stat-card">
                <div class="stat-icon c-blue">📊</div>
                <div class="stat-info">
                  <div class="stat-value">${stats.global.overall_avg != null ? stats.global.overall_avg.toFixed(1) : '-'}</div>
                  <div class="stat-label">整体平均分</div>
                </div>
              </div>
            </div>

            <!-- 各班统计 -->
            ${stats.classes.length > 0 ? `
            <div class="page-header" style="margin-top:32px">
              <h2>各班统计</h2>
            </div>
            <div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>班级</th>
                    <th>学生数</th>
                    <th>已测评人数</th>
                    <th>测评率</th>
                    <th>平均分</th>
                  </tr>
                </thead>
                <tbody>
                  ${stats.classes.map(c => `
                    <tr>
                      <td>${escHtml(c.class_name)}</td>
                      <td>${c.student_count}</td>
                      <td>${c.evaluated_count}</td>
                      <td>
                        <div class="card-progress">
                          <div class="progress-bar"><div class="progress-fill" style="width:${c.student_count > 0 ? Math.round(c.evaluated_count / c.student_count * 100) : 0}%"></div></div>
                          <span>${c.student_count > 0 ? Math.round(c.evaluated_count / c.student_count * 100) : 0}%</span>
                        </div>
                      </td>
                      <td>${c.avg_score != null ? c.avg_score.toFixed(1) : '-'}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
            ` : ''}
          </main>
        </div>
      `;
    } catch (e) {
      container.innerHTML = `<div class="error-page"><p>加载失败: ${e.message}</p></div>`;
    }

    return this;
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
