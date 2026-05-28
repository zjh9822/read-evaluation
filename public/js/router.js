const Router = {
  routes: {},
  currentView: null,

  register(path, handler) {
    this.routes[path] = handler;
  },

  navigate(path) {
    history.pushState(null, '', path);
    this.handleRoute();
  },

  getParams(pattern, path) {
    const patternParts = pattern.split('/');
    const pathParts = path.split('/');
    if (patternParts.length !== pathParts.length) return null;
    const params = {};
    for (let i = 0; i < patternParts.length; i++) {
      if (patternParts[i].startsWith(':')) {
        params[patternParts[i].slice(1)] = pathParts[i];
      } else if (patternParts[i] !== pathParts[i]) {
        return null;
      }
    }
    return params;
  },

  async handleRoute() {
    const path = window.location.pathname || '/';
    const container = document.getElementById('app-main');
    if (!container) return;

    let matched = null;
    let params = null;

    for (const [pattern, handler] of Object.entries(this.routes)) {
      params = this.getParams(pattern, path);
      if (params !== null) {
        matched = handler;
        break;
      }
    }

    if (matched) {
      try {
        if (this.currentView && this.currentView.destroy) {
          this.currentView.destroy();
        }
        this.currentView = await matched(container, params);
      } catch (err) {
        console.error('路由错误:', err);
        container.innerHTML = `<div class="error-page"><h2>出错了</h2><p>${escHtml(err.message)}</p></div>`;
      }
    } else {
      this.navigate('/student/login');
    }
  },

  init() {
    window.addEventListener('popstate', () => this.handleRoute());

    // 拦截内部链接点击，使用 History API 导航
    document.addEventListener('click', (e) => {
      const link = e.target.closest('a');
      if (!link) return;
      const href = link.getAttribute('href');
      if (!href) return;
      // 只拦截内部路径
      if (href.startsWith('http://') || href.startsWith('https://') ||
          href.startsWith('mailto:') || href.startsWith('tel:') ||
          href.startsWith('#') || link.hasAttribute('download') ||
          link.getAttribute('target') === '_blank') return;

      e.preventDefault();
      this.navigate(href);
    });

    this.handleRoute();
  }
};
