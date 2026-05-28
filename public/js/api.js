const API = {
  base: '',

  async request(method, path, body) {
    const headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    };
    const token = Auth.getToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const options = { method, headers };
    if (body && method !== 'GET') {
      options.body = JSON.stringify(body);
    }

    const res = await fetch(this.base + path, options);

    // 稳健解析：text() 无类型限制，再 try-catch JSON.parse
    // 避免依赖 Content-Type 头（部分代理/中间件可能改写）
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      // 响应体不是合法 JSON（如 HTML 错误页）
      if (res.status === 401) {
        Auth.clearSession();
        throw new Error('登录已过期，请重新登录');
      }
      throw new Error('服务异常，请稍后重试');
    }

    if (!res.ok) {
      if (res.status === 401) {
        Auth.clearSession();
      }
      throw new Error(data.error || '请求失败');
    }
    return data;
  },

  get(path) { return this.request('GET', path); },
  post(path, body) { return this.request('POST', path, body); },
  put(path, body) { return this.request('PUT', path, body); },
  delete(path) { return this.request('DELETE', path); },

  async upload(path, formData) {
    const token = Auth.getToken();
    const headers = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    const res = await fetch(this.base + path, { method: 'POST', headers, body: formData });

    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new Error('服务异常，请稍后重试');
    }

    if (!res.ok) {
      throw new Error(data.error || '上传失败');
    }
    return data;
  },

  async download(path, filename) {
    const token = Auth.getToken();
    const headers = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(this.base + path, { headers });
    if (!res.ok) {
      const text = await res.text();
      let err;
      try { err = JSON.parse(text).error; } catch (e) {}
      throw new Error(err || '下载失败');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'template.xlsx';
    a.click();
    URL.revokeObjectURL(url);
  }
};
