const StudentLoginView = {
  async render(container) {
    container.innerHTML = `
      <div class="login-container">
        <div class="login-card">
          <div class="login-header">
            <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
              <rect width="48" height="48" rx="12" fill="#EEF2FF"/>
              <path d="M24 12L30 18L24 24L18 18L24 12Z" fill="#4F46E5"/>
              <path d="M18 20L24 26L30 20V32C30 33.1 29.1 34 28 34H20C18.9 34 18 33.1 18 32V20Z" fill="#4F46E5" opacity="0.6"/>
            </svg>
            <h1>英语朗读测评</h1>
            <p>选择班级并输入姓名开始练习</p>
          </div>
          <form id="studentLoginForm" class="login-form">
            <div class="form-group">
              <label for="sClass">班级</label>
              <select id="sClass" required>
                <option value="">-- 请选择班级 --</option>
              </select>
            </div>
            <div class="form-group">
              <label for="sName">姓名</label>
              <input type="text" id="sName" placeholder="请输入姓名" required autocomplete="off">
            </div>
            <div id="sError" class="form-error" style="display:none"></div>
            <button type="submit" class="btn-primary btn-full">进入测评</button>
          </form>
          <div class="login-footer">
            <a href="/teacher/login">教师登录</a>
          </div>
        </div>
      </div>
    `;

    await this.loadClasses();
    this.bindEvents();
    return this;
  },

  async loadClasses() {
    try {
      const classes = await API.get('/api/classes/names');
      const select = document.getElementById('sClass');
      classes.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.id;
        opt.textContent = c.name;
        select.appendChild(opt);
      });
    } catch (e) {
      console.error('加载班级失败:', e);
    }
  },

  bindEvents() {
    document.getElementById('studentLoginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const classId = document.getElementById('sClass').value;
      const name = document.getElementById('sName').value.trim();
      const errorEl = document.getElementById('sError');

      if (!classId || !name) {
        errorEl.textContent = '请填写所有字段';
        errorEl.style.display = 'block';
        return;
      }

      try {
        const data = await API.post('/api/student/login', { class_id: parseInt(classId), name });
        Auth.setSession(data.token, { ...data.student, role: 'student' });
        Router.navigate('/student/home');
      } catch (err) {
        errorEl.textContent = err.message;
        errorEl.style.display = 'block';
      }
    });
  },

  destroy() {}
};
