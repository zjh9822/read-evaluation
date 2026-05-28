const TeacherLoginView = {
  needInit: false,

  async render(container) {
    // 先检查是否需要初始化
    try {
      const data = await API.get('/api/teacher/check-init');
      this.needInit = data.needInit;
    } catch (e) {
      this.needInit = false;
    }

    const title = this.needInit ? '首次设置管理员账号' : '教师登录';
    const btnText = this.needInit ? '创建管理员账号' : '登录';

    container.innerHTML = `
      <div class="login-container teacher-login">
        <div class="login-card">
          <div class="login-header">
            <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
              <rect width="48" height="48" rx="12" fill="#FFF7ED"/>
              <path d="M24 14C26.2 14 28 15.8 28 18C28 20.2 26.2 22 24 22C21.8 22 20 20.2 20 18C20 15.8 21.8 14 24 14Z" fill="#F97316"/>
              <path d="M16 30C16 27.8 19.6 26 24 26C28.4 26 32 27.8 32 30V32C32 33.1 31.1 34 30 34H18C16.9 34 16 33.1 16 32V30Z" fill="#F97316" opacity="0.6"/>
            </svg>
            <h1>${title}</h1>
            <p>${this.needInit ? '首次使用请设置管理员账号' : '请输入管理员账号密码'}</p>
          </div>
          <form id="teacherLoginForm" class="login-form">
            <div class="form-group">
              <label for="tUser">用户名</label>
              <input type="text" id="tUser" placeholder="请输入用户名" required autocomplete="off">
            </div>
            <div class="form-group">
              <label for="tPass">密码</label>
              <input type="password" id="tPass" placeholder="请输入密码" required>
            </div>
            <div id="tError" class="form-error" style="display:none"></div>
            <button type="submit" class="btn-primary btn-full">${btnText}</button>
          </form>
          <div class="login-footer">
            <a href="/student/login">学生登录</a>
          </div>
        </div>
      </div>
    `;

    this.bindEvents();
    return this;
  },

  bindEvents() {
    document.getElementById('teacherLoginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = document.getElementById('tUser').value.trim();
      const password = document.getElementById('tPass').value;
      const errorEl = document.getElementById('tError');

      if (!username || !password) {
        errorEl.textContent = '请填写用户名和密码';
        errorEl.style.display = 'block';
        return;
      }

      try {
        const endpoint = this.needInit ? '/api/teacher/init' : '/api/teacher/login';
        const data = await API.post(endpoint, { username, password });
        Auth.setSession(data.token, { username: data.username, role: data.role || 'teacher' });
        if (data.role === 'admin') {
          Router.navigate('/admin/dashboard');
        } else {
          Router.navigate('/teacher/dashboard');
        }
      } catch (err) {
        errorEl.textContent = err.message;
        errorEl.style.display = 'block';
      }
    });
  },

  destroy() {}
};
