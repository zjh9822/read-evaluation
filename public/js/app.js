/**
 * 通用应用工具 — 自定义模态弹窗
 * 替代浏览器原生 alert() / confirm() / prompt()
 */
const App = {
  _modalId: 0,

  _showModal(html, options = {}) {
    const id = 'app-modal-' + (++this._modalId);
    this._showModalContent(id, html, options);
    return id;
  },

  _showModalContent(id, html, options = {}) {
    const div = document.createElement('div');
    div.id = id;
    div.innerHTML = `
      <div class="modal-overlay">
        <div class="modal" style="max-width:440px">
          <div class="modal-header">
            <h3>${options.title || '提示'}</h3>
            ${options.closable !== false ? '<button onclick="document.getElementById(\'' + id + '\').remove()">&times;</button>' : ''}
          </div>
          <div class="modal-body">${html}</div>
        </div>
      </div>
    `;
    document.body.appendChild(div);
    return id;
  },

  /** 信息提示 */
  alert(message) {
    const id = this._showModal(`<p style="white-space:pre-wrap">${this._esc(message)}</p>`, { title: '提示' });
    const el = document.getElementById(id);
    const overlay = el.querySelector('.modal-overlay');
    overlay.addEventListener('click', (e) => { if (e.target === overlay) el.remove(); });
    // 添加关闭按钮
    const body = el.querySelector('.modal-body');
    const btnDiv = document.createElement('div');
    btnDiv.style.cssText = 'margin-top:20px;text-align:right';
    btnDiv.innerHTML = '<button class="btn-primary" onclick="document.getElementById(\'' + id + '\').remove()">确定</button>';
    body.appendChild(btnDiv);
  },

  /** 确认对话框 → Promise<boolean> */
  confirm(message) {
    return new Promise((resolve) => {
      const id = this._showModal(`<p style="white-space:pre-wrap">${this._esc(message)}</p>`, { title: '确认操作', closable: false });
      const el = document.getElementById(id);
      const body = el.querySelector('.modal-body');
      const btnDiv = document.createElement('div');
      btnDiv.className = 'modal-footer';
      btnDiv.innerHTML = `
        <button class="btn-secondary" id="${id}-cancel">取消</button>
        <button class="btn-danger" id="${id}-ok">确定</button>
      `;
      body.appendChild(btnDiv);
      document.getElementById(id + '-cancel').addEventListener('click', () => { el.remove(); resolve(false); });
      document.getElementById(id + '-ok').addEventListener('click', () => { el.remove(); resolve(true); });
    });
  },

  /** 输入对话框 → Promise<string|null>，取消返回 null */
  prompt(label, defaultValue = '') {
    return new Promise((resolve) => {
      const id = 'app-modal-' + (++this._modalId);
      this._showModalContent(id, `
        <div class="form-group">
          <label>${this._esc(label)}</label>
          <input id="${id}-input" value="${this._esc(defaultValue)}" placeholder="请输入">
        </div>
      `, { title: '输入', closable: false });
      const el = document.getElementById(id);
      const body = el.querySelector('.modal-body');
      const btnDiv = document.createElement('div');
      btnDiv.className = 'modal-footer';
      btnDiv.innerHTML = `
        <button class="btn-secondary" id="${id}-cancel">取消</button>
        <button class="btn-primary" id="${id}-ok">确定</button>
      `;
      body.appendChild(btnDiv);

      const input = document.getElementById(id + '-input');
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { el.remove(); resolve(input.value); } });
      input.focus();
      input.select();

      document.getElementById(id + '-cancel').addEventListener('click', () => { el.remove(); resolve(null); });
      document.getElementById(id + '-ok').addEventListener('click', () => { el.remove(); resolve(input.value); });
    });
  },

  _esc(str) {
    if (!str) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
};
