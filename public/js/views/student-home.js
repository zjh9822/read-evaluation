const StudentHomeView = {
  // ── 状态 ──
  audioChunks: [],
  mediaStream: null,
  audioContext: null,
  audioBufferForPlay: null,
  ws: null,
  isRecording: false,
  pcm16kData: null,
  recordTimer: null,
  assessments: [],     // 任务列表
  activeAssessmentId: null,
  async render(container) {
    if (!Auth.isLoggedIn() || Auth.getRole() !== 'student') {
      Router.navigate('/student/login');
      return;
    }

    try {
      const r = await API.get('/api/student/assessments');
      this.assessments = r || [];
    } catch (e) {
      this.assessments = [];
    }

    this.activeAssessmentId = this.assessments.length > 0 ? this.assessments[0].id : null;
    // 渲染前先加载任务详情，确保文本区显示朗读内容而非标题
    if (this.activeAssessmentId) {
      await this.loadAssessmentDetail(this.activeAssessmentId);
    }
    this.renderLayout(container);
    return this;
  },

  renderLayout(container) {
    const user = Auth.getUser();

    // 生成任务下拉选项（按时间倒序，最新的在前）
    const taskOptions = this.assessments.length > 0
      ? this.assessments.map(a => `<option value="${a.id}" ${a.id === this.activeAssessmentId ? 'selected' : ''}>${escHtml(a.title)}（${a.category_labels || ''}）— ${a.item_count}题</option>`).join('')
      : '<option value="">暂无任务</option>';

    // 根据当前选中任务 + 题型，获取展示文本
    const currentText = this.getCurrentText();

    container.innerHTML = `
      <div class="eval-layout">
        <!-- 顶部导航 -->
        <header class="eval-topbar">
          <div class="eval-brand">
            <svg width="28" height="28" viewBox="0 0 48 48" fill="none">
              <rect width="48" height="48" rx="12" fill="#EEF2FF"/>
              <path d="M24 12L30 18L24 24L18 18L24 12Z" fill="#4F46E5"/>
            </svg>
            <span class="eval-brand-text">英语朗读测评</span>
          </div>
          <div class="eval-user">
            <span>${escHtml(user.name)} | ${escHtml(user.class_name)}</span>
            <button class="btn-back" onclick="Router.navigate('/student/history')">练习历史</button>
            <button class="btn-back" onclick="Auth.logout()">退出</button>
          </div>
        </header>

        <!-- 主体：上下单列 -->
        <div class="eval-body">
          <!-- 上部：评测设置面板 -->
          <aside class="eval-left">
            <div class="eval-left-inner">

              <!-- 任务选择下拉框 -->
              <div class="eval-section">
                <div class="eval-section-title">选择任务</div>
                <select id="taskSelect" class="eval-task-select" onchange="StudentHomeView.onTaskChange(this.value)">
                  ${taskOptions}
                </select>
              </div>

              <!-- 任务文本 -->
              <div class="eval-section">
                <div class="eval-section-title">任务文本</div>
                <textarea id="refText" class="eval-textarea" readonly
                  placeholder="请先选择任务">${escHtml(currentText)}</textarea>
                <div id="wordCount" class="eval-word-count">${currentText.length} 字符</div>
              </div>

              <!-- 录音控制 -->
              <div class="eval-section">
                <div class="eval-section-title">录音控制</div>
                <div class="eval-record-btns">
                  <button id="btnRecord" class="btn-record" onclick="StudentHomeView.toggleRecording()">
                    🎤 开始录音
                  </button>
                  <button id="btnStop" class="btn-stop" style="display:none"
                    onclick="StudentHomeView.stopRecordingOnly()">
                    ⏹ 停止录音
                  </button>
                  <button id="btnPlay" class="btn-play" style="display:none"
                    onclick="StudentHomeView.playRecording()">
                    ▶ 试听
                  </button>
                </div>
                <div id="recordingStatus" class="eval-recording-status" style="display:none">
                  <span class="eval-dot"></span>
                  <span id="recordTimer">00:00</span>
                  <div class="eval-volume-bar"><div id="volumeLevel" class="eval-volume-fill"></div></div>
                </div>
              </div>

              <!-- 开始评测按钮 -->
              <div class="eval-section">
                <button id="btnEvaluate" class="btn-evaluate"
                  onclick="StudentHomeView.startEvaluationDirectly()">
                  🔍 开始评测
                </button>
              </div>

              <!-- 状态提示 -->
              <div id="evalError" class="eval-error" style="display:none"></div>
              <div id="evalStatus" class="eval-status" style="display:none">评测中...</div>
            </div>
          </aside>

          <!-- 下部：结果展示面板 -->
          <section class="eval-right">
            <div id="resultPlaceholder" class="eval-placeholder">
              <svg width="80" height="80" viewBox="0 0 80 80">
                <circle cx="40" cy="40" r="36" fill="#EEF2FF"/>
                <path d="M32 25L52 40L32 55V25Z" fill="#4F46E5" opacity="0.7"/>
              </svg>
              <p class="eval-placeholder-title">等待评测结果</p>
              <div class="eval-placeholder-tags">
                <span class="eval-tag">AI 语音评测</span>
                <span class="eval-tag">多维度评分</span>
                <span class="eval-tag">逐词分析</span>
              </div>
            </div>
            <div id="resultArea" style="display:none">
              <div class="result-total">
                <svg id="scoreRing" width="160" height="160" viewBox="0 0 160 160"></svg>
              </div>
              <div class="result-dimensions">
                <div class="dim-card"><span class="dim-label">准确度</span><span class="dim-weight">权重50%</span><span id="dimAccuracy" class="dim-score">—</span></div>
                <div class="dim-card"><span class="dim-label">流利度</span><span class="dim-weight">权重30%</span><span id="dimFluency" class="dim-score">—</span></div>
                <div class="dim-card"><span class="dim-label">标准度</span><span class="dim-weight">权重20%</span><span id="dimStandard" class="dim-score">—</span></div>
                <div class="dim-card"><span class="dim-label">完整度</span><span class="dim-weight">综合系数</span><span id="dimIntegrity" class="dim-score">—</span></div>
              </div>
              <div class="result-formula" id="resultFormula"></div>
              <div class="result-word-table-wrap" id="resultWordTable"></div>
              <div id="resultWarning" class="result-warning" style="display:none"></div>
            </div>
          </section>
        </div>

        <footer class="eval-footer">
          copyright © 2026 英语朗读测评系统
        </footer>
      </div>
    `;
    this.audioBufferForPlay = null;
    this.pcm16kData = null;
  },

  // ── 任务切换 ──
  onTaskChange(assessmentId) {
    this.activeAssessmentId = assessmentId ? parseInt(assessmentId) : null;
    this.currentAssessmentDetail = null;  // 清除旧任务缓存
    this.updateUIForCurrentTask();
    if (this.activeAssessmentId) {
      this.loadAssessmentDetail(this.activeAssessmentId);
    }
  },

  updateUIForCurrentTask() {
    const ta = document.getElementById('refText');
    if (ta) {
      ta.value = this.getCurrentText();
      const wc = document.getElementById('wordCount');
      if (wc) wc.textContent = ta.value.length + ' 字符';
    }
  },

  // 获取当前任务的文本（所有类别合并）
  getCurrentText() {
    if (!this.activeAssessmentId) return '';
    // 优先使用已加载的详情中的 items content（合并所有类别）
    if (this.currentAssessmentDetail && this.currentAssessmentDetail.items) {
      const allItems = [];
      ['read_sentence','read_chapter','read_word'].forEach(cat => {
        const items = this.currentAssessmentDetail.items[cat];
        if (items && items.length > 0) {
          items.forEach(it => {
            const c = (it && typeof it === 'object') ? it.content : it;
            if (c) allItems.push(typeof c === 'string' ? c : String(c));
          });
        }
      });
      if (allItems.length > 0) return allItems.join('\n\n');
    }
    // 回退：显示任务标题作为占位
    const asm = this.assessments.find(a => a.id === this.activeAssessmentId);
    return asm ? (asm.title || '') : '';
  },

  // 当页面加载后，自动加载第一个任务的详情
  async afterRender() {
    if (this.activeAssessmentId) {
      await this.loadAssessmentDetail(this.activeAssessmentId);
    }
  },

  async loadAssessmentDetail(assessmentId) {
    try {
      const data = await API.get(`/api/student/assessment/${assessmentId}`);
      this.currentAssessmentDetail = data;
      // 提取第一个 item_id 用于保存成绩
      this.currentItemId = null;
      if (data && data.items) {
        for (const cat of ['read_sentence','read_chapter','read_word']) {
          const items = data.items[cat];
          if (items && items.length > 0) {
            this.currentItemId = items[0].id;
            break;
          }
        }
      }
      this.updateUIForCurrentTask();
    } catch (e) {
      console.error('加载任务详情失败', e);
    }
  },

  // ── 录音逻辑 ──
  async toggleRecording() {
    if (this.isRecording) return;
    this.isRecording = true;
    document.getElementById('btnRecord').style.display = 'none';
    document.getElementById('btnStop').style.display = 'inline-flex';
    document.getElementById('btnPlay').style.display = 'none';
    document.getElementById('btnEvaluate').style.display = 'none';
    document.getElementById('recordingStatus').style.display = 'flex';
    document.getElementById('resultArea').style.display = 'none';
    document.getElementById('resultPlaceholder').style.display = 'flex';
    this.hideMsg();
    this.audioChunks = [];
    try {
      // 尝试获取麦克风 — 某些环境下 navigator.mediaDevices 可能不存在
      const md = navigator.mediaDevices;
      if (!md || !md.getUserMedia) {
        if (!window.isSecureContext) {
          throw new Error('当前页面非安全环境，麦克风不可用。请在 Edge 地址栏访问 edge://flags/#unsafely-treat-insecure-origin-as-secure，添加本机IP后重启浏览器。');
        }
        throw new Error('浏览器不支持麦克风，请使用最新版 Chrome 或 Edge 浏览器。');
      }
      try {
        this.mediaStream = await md.getUserMedia({
          audio: { sampleRate: 44100, channelCount: 1, echoCancellation: true }
        });
      } catch (mediaErr) {
        if ((mediaErr.name === 'NotAllowedError' || mediaErr.name === 'SecurityError') && !window.isSecureContext) {
          throw new Error('麦克风被安全策略阻止。请在 Edge 地址栏访问 edge://flags/#unsafely-treat-insecure-origin-as-secure，添加本机IP地址后重启浏览器。');
        }
        throw mediaErr;
      }
      this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
      const source = this.audioContext.createMediaStreamSource(this.mediaStream);
      const analyser = this.audioContext.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const processor = this.audioContext.createScriptProcessor(4096, 1, 1);
      source.connect(processor);
      processor.connect(this.audioContext.destination);
      processor.onaudioprocess = (e) => {
        if (!this.isRecording) return;
        const input = e.inputBuffer.getChannelData(0);
        this.audioChunks.push(new Float32Array(input));
        const data = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a,b)=>a+b,0)/data.length;
        const volEl = document.getElementById('volumeLevel');
        if (volEl) {
          volEl.style.width = Math.min(100, avg*2) + '%';
          // 音量分段着色：绿→黄→红
          let volColor = 'var(--color-success)';
          if (avg > 35) volColor = 'var(--color-warning)';
          if (avg > 70) volColor = 'var(--color-danger)';
          volEl.style.background = volColor;
        }
      };
      let seconds = 0;
      this.recordTimer = setInterval(()=>{
        seconds++;
        const m = Math.floor(seconds/60).toString().padStart(2,'0');
        const s = (seconds%60).toString().padStart(2,'0');
        const el = document.getElementById('recordTimer');
        if (el) el.textContent = `${m}:${s}`;
        if (seconds >= 120) this.autoStopAndEvaluate();
      }, 1000);
    } catch(e) {
      this.isRecording = false;
      this.showMsg('无法访问麦克风: '+e.message);
      this.resetRecordUI();
    }
  },

  autoStopAndEvaluate() {
    this.isRecording = false;
    clearInterval(this.recordTimer);
    if (this.mediaStream) { this.mediaStream.getTracks().forEach(t=>t.stop()); this.mediaStream=null; }
    if (this.audioContext) { this.audioContext.close(); this.audioContext=null; }
    document.getElementById('btnStop').style.display = 'none';
    document.getElementById('recordingStatus').style.display = 'none';
    if (this.audioChunks.length === 0) {
      this.showMsg('没有录制到音频');
      this.resetRecordUI();
      return;
    }
    this.processAudioAndEvaluate();
  },

  stopRecordingOnly() {
    this.isRecording = false;
    clearInterval(this.recordTimer);
    if (this.mediaStream) { this.mediaStream.getTracks().forEach(t=>t.stop()); this.mediaStream=null; }
    if (this.audioContext) { this.audioContext.close(); this.audioContext=null; }
    document.getElementById('btnStop').style.display = 'none';
    document.getElementById('recordingStatus').style.display = 'none';
    document.getElementById('btnRecord').style.display = 'inline-flex';
    document.getElementById('btnPlay').style.display = 'inline-flex';
    document.getElementById('btnEvaluate').style.display = 'inline-flex';
    this.prepareAudioBuffer();
  },

  prepareAudioBuffer() {
    if (this.audioChunks.length === 0) return;
    let totalLen = 0;
    this.audioChunks.forEach(c=> totalLen += c.length);
    const merged = new Float32Array(totalLen);
    let off = 0;
    this.audioChunks.forEach(c=>{ merged.set(c, off); off += c.length; });
    const ratio = 44100/16000;
    const newLen = Math.floor(merged.length / ratio);
    const resampled = new Float32Array(newLen);
    for (let i=0; i<newLen; i++) {
      const src = i * ratio;
      const fl = Math.floor(src);
      const fc = Math.min(fl+1, merged.length-1);
      const t = src - fl;
      resampled[i] = merged[fl]*(1-t) + merged[fc]*t;
    }
    const int16 = new Int16Array(resampled.length);
    for (let i=0; i<resampled.length; i++) {
      const s = Math.max(-1, Math.min(1, resampled[i]));
      int16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
    }
    this.pcm16kData = new Uint8Array(int16.buffer);
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const ab = audioCtx.createBuffer(1, resampled.length, 16000);
    const ch = ab.getChannelData(0);
    for (let i=0; i<resampled.length; i++) ch[i] = resampled[i];
    this.audioBufferForPlay = ab;
  },

  playRecording() {
    if (!this.audioBufferForPlay) return;
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const source = audioCtx.createBufferSource();
    source.buffer = this.audioBufferForPlay;
    source.connect(audioCtx.destination);
    source.start();
  },

  startEvaluationDirectly() {
    if (!this.pcm16kData || this.pcm16kData.length === 0) {
      this.showMsg('请先录音');
      return;
    }
    document.getElementById('btnPlay').style.display = 'none';
    document.getElementById('btnEvaluate').style.display = 'none';
    document.getElementById('btnRecord').style.display = 'inline-flex';
    this.sendAudioForEvaluation();
  },

  processAudioAndEvaluate() {
    this.prepareAudioBuffer();
    if (!this.pcm16kData || this.pcm16kData.length === 0) {
      this.showMsg('没有录制到音频');
      this.resetRecordUI();
      return;
    }
    this.sendAudioForEvaluation();
  },

  async sendAudioForEvaluation() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}`;
    document.getElementById('evalStatus').style.display = 'block';
    this.hideMsg();
    try {
      this.ws = new WebSocket(wsUrl);
      this.ws.onopen = () => {
        // 获取当前任务文本
        const refText = document.getElementById('refText').value;
        this.ws.send(JSON.stringify({
          type: 'init', category: 'read_sentence', ent: 'en_vip',
          text: refText,
          aue: 'raw', auf: 'audio/L16;rate=16000'
        }));
      };
      this.ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        this.ws.close();
        document.getElementById('evalStatus').style.display = 'none';
        if (msg.type === 'result') {
          this.displayResult(msg.parsed);
          this.saveResult(msg.parsed);
        } else if (msg.type === 'error') {
          this.showMsg(msg.message);
          this.resetRecordUI();
        }
      };
      this.ws.onerror = () => {
        document.getElementById('evalStatus').style.display = 'none';
        this.showMsg('评测服务连接失败');
        this.resetRecordUI();
      };
      await new Promise(resolve => {
        const check = () => {
          if (!this.ws || this.ws.readyState===WebSocket.OPEN || this.ws.readyState===WebSocket.CLOSED) resolve();
          else setTimeout(check, 50);
        };
        check();
      });
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      await new Promise(r=>setTimeout(r, 500));
      const chunkSize = 1280;
      for (let i=0; i<this.pcm16kData.length; i+=chunkSize) {
        const chunk = this.pcm16kData.slice(i, i+chunkSize);
        // 修复 TypedArray buffer 陷阱：.slice() 共享底层 ArrayBuffer，
        // 必须用 .buffer.slice(byteOffset, byteOffset+byteLength) 提取正确的子区间
        const chunkBuf = chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength);
        const base64 = this.arrayBufferToBase64(chunkBuf);
        const isFirst = i===0;
        const isLast = i+chunkSize >= this.pcm16kData.length;
        this.ws.send(JSON.stringify({
          type: 'audio', data: base64,
          aus: isFirst?1:isLast?4:2, status: isLast?2:1
        }));
        await new Promise(r=>setTimeout(r, 30));
      }
    } catch(e) {
      document.getElementById('evalStatus').style.display = 'none';
      this.showMsg('评测失败: '+e.message);
      this.resetRecordUI();
    }
  },

  displayResult(parsed) {
    const total = parsed.total_score || 0;
    const accuracy = parsed.accuracy_score || 0;
    const fluency = parsed.fluency_score || 0;
    const standard = parsed.standard_score || 0;
    const integrity = parsed.integrity_score || 0;
    let level = '需加强';
    if (total>=90) level='优秀'; else if (total>=75) level='良好'; else if (total>=60) level='一般';
    const levelColors = {'优秀':'#10B981','良好':'#4F46E5','一般':'#F59E0B','需加强':'#EF4444'};
    const color = levelColors[level];

    document.getElementById('resultPlaceholder').style.display = 'none';
    document.getElementById('resultArea').style.display = 'block';

    const circ = 2*Math.PI*60;
    const dash = (total/100)*circ;
    document.getElementById('scoreRing').innerHTML = `
      <circle cx="80" cy="80" r="60" fill="none" stroke="#E5E7EB" stroke-width="10"/>
      <circle cx="80" cy="80" r="60" fill="none" stroke="${color}" stroke-width="10"
        stroke-dasharray="${dash} ${circ}" stroke-linecap="round" transform="rotate(-90 80 80)"
        style="transition: stroke-dasharray 0.8s ease"/>
      <text x="80" y="72" text-anchor="middle" font-size="36" font-weight="500" fill="#111827">${total.toFixed(0)}</text>
      <text x="80" y="95" text-anchor="middle" font-size="14" fill="${color}">${level}</text>
    `;
    document.getElementById('dimAccuracy').textContent = accuracy.toFixed(0);
    document.getElementById('dimFluency').textContent = fluency.toFixed(0);
    document.getElementById('dimStandard').textContent = standard.toFixed(0);
    document.getElementById('dimIntegrity').textContent = integrity.toFixed(0);

    const formulas = '总分 = 准确度×50% + 流利度×30% + 标准度×20%';
    document.getElementById('resultFormula').textContent = formulas;

    if (parsed.details && parsed.details.length>0) {
      document.getElementById('resultWordTable').innerHTML = `
        <h4>逐词分析</h4>
        <table class="word-table">
          <thead><tr><th>单词</th><th>得分</th><th>状态</th></tr></thead>
          <tbody>
            ${parsed.details.map(d=>`
              <tr class="${d.dp_message===0?'':'word-warn'}">
                <td>${escHtml(d.content)}</td>
                <td>${d.score.toFixed(0)}</td>
                <td>${d.dp_text||'正确'}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    } else {
      document.getElementById('resultWordTable').innerHTML = '';
    }
    const warnEl = document.getElementById('resultWarning');
    if (parsed.is_rejected) {
      warnEl.style.display = 'block';
      warnEl.textContent = '⚠️ 评测异常：音频质量较差或无法识别，请重新录音';
    } else {
      warnEl.style.display = 'none';
    }
    this.resetRecordUI();
  },

  arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i=0; i<bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  },

  showMsg(msg) {
    const el = document.getElementById('evalError');
    if (!el) return;
    el.textContent = msg;
    el.style.display = msg ? 'block' : 'none';
  },
  hideMsg() { this.showMsg(''); },

  // ── 保存成绩到服务器 ──
  async saveResult(parsed) {
    if (!this.currentItemId) {
      console.warn('保存成绩失败：缺少评测项ID');
      return;
    }
    try {
      const details = parsed.details ? JSON.stringify(parsed.details) : null;
      await API.post('/api/student/records', {
        item_id: this.currentItemId,
        total_score: parsed.total_score,
        accuracy_score: parsed.accuracy_score,
        fluency_score: parsed.fluency_score,
        standard_score: parsed.standard_score,
        integrity_score: parsed.integrity_score,
        is_rejected: parsed.is_rejected ? 1 : 0,
        details_json: details
      });
    } catch(e) { console.error('保存结果失败:', e); }
  },

  resetRecordUI() {
    const bR = document.getElementById('btnRecord');
    if (bR) bR.style.display = 'inline-flex';
    const bS = document.getElementById('btnStop');
    if (bS) bS.style.display = 'none';
    const bP = document.getElementById('btnPlay');
    if (bP) bP.style.display = 'none';
    const bE = document.getElementById('btnEvaluate');
    if (bE) bE.style.display = 'inline-flex';
    const st = document.getElementById('recordingStatus');
    if (st) st.style.display = 'none';
  },

  destroy() {
    this.isRecording = false;
    if (this.recordTimer) clearInterval(this.recordTimer);
    if (this.mediaStream) this.mediaStream.getTracks().forEach(t=>t.stop());
    if (this.audioContext) this.audioContext.close();
    if (this.ws) this.ws.close();
  }
};
