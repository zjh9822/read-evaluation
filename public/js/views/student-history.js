const StudentHistoryView = {
  async render(container) {
    if (!Auth.isLoggedIn() || Auth.getRole() !== 'student') {
      Router.navigate('/student/login');
      return;
    }

    const user = Auth.getUser();
    let records = [];

    try {
      records = await API.get('/api/student/records');
    } catch (e) {
      container.innerHTML = `<div class="error-page"><p>${e.message}</p><a href="/student/home">返回</a></div>`;
      return;
    }

    const catNames = { read_sentence: '句子', read_chapter: '篇章', read_word: '单词' };

    container.innerHTML = `
      <div class="student-layout">
        <header class="student-header">
          <div class="header-brand">
            <svg width="32" height="32" viewBox="0 0 48 48" fill="none"><rect width="48" height="48" rx="12" fill="#EEF2FF"/><path d="M24 12L30 18L24 24L18 18L24 12Z" fill="#4F46E5"/></svg>
            <span>练习历史</span>
          </div>
          <div class="header-user">
            <span>${escHtml(user.name)} | ${escHtml(user.class_name)}</span>
            <button class="btn-secondary-sm" onclick="Router.navigate('/student/home')">返回测评</button>
          </div>
        </header>
        <main class="student-main">
          ${records.length === 0 ? '<div class="empty-state">暂无练习记录</div>' : `
            <table class="data-table">
              <thead><tr><th>测评</th><th>类别</th><th>内容</th><th>总分</th><th>时间</th></tr></thead>
              <tbody>
                ${records.map(r => `
                  <tr>
                    <td>${escHtml(r.assessment_title)}</td>
                    <td><span class="tag">${catNames[r.category] || r.category}</span></td>
                    <td class="text-ellipsis">${escHtml(r.content ? r.content.substring(0, 40) : '')}${r.content && r.content.length > 40 ? '...' : ''}</td>
                    <td>${r.total_score != null ? r.total_score.toFixed(1) : '-'}</td>
                    <td>${r.created_at || '-'}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `}
        </main>
      </div>
    `;

    return this;
  },

  destroy() {}
};
