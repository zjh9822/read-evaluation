const StudentEvaluateView = {
  assessment: null,
  items: [],
  currentIndex: 0,
  audioChunks: [],
  mediaStream: null,
  audioContext: null,
  audioBufferForPlay: null,   // 录制好的音频 buffer（用于试听）
  ws: null,
  isRecording: false,
  pcm16kData: null,
  recordTimer: null,
  contentByCategory: null,
  activeCategory: 'read_sentence',

  async render(container, params) {
    if (!Auth.isLoggedIn() || Auth.getRole() !== 'student') {
      Router.navigate('/student/login');
      return;
    }
    try {
      const data = await API.get(`/api/student/assessment/${params.id}`);
      this.assessment = data;
      this.items = data.items;
      this.currentIndex = 0;
    } catch (e) {
      container.innerHTML = `<div class="error-page"><p>${escHtml(e.message)}</p><a href="/student/home">返回</a></div>`;
      return;
    }
    try {
      this.contentByCategory = await API.get('/api/student/content-by-category');
    } catch (e) {
      this.contentByCategory = { read_sentence: [], read_chapter: [], read_word: [] };
    }
    this.activeCategory = this.assessment.category || 'read_sentence';
    this.renderLayout(container);
    return this;
  },

  renderLayout(container) {
    const user = Auth.getUser();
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
            <span>${escHtml(user.name)}</span>
            <button class="btn-back" onclick="Router.navigate('/student/home')">返回首页</button>
          </div>
        </header>

        <!-- 主体：左440 + 右自适应 -->
        <div class="eval-body">
          <!-- 左侧：评测设置面板 -->
          <aside class="eval-left">
            <div class="eval-left-inner">

              <!-- 题型选择 -->
              <div class="eval-section">
                <div class="eval-section-title">题型选择</div>
                <div class="eval-type-tabs">
                  <button class="eval-type-tab ${this.activeCategory==='read_sentence'?'active':''}"
                    onclick="StudentEvaluateView.switchCategory('read_sentence')">句子朗读</button>
                  <button class="eval-type-tab ${this.activeCategory==='read_chapter'?'active':''}"
                    onclick="StudentEvaluateView.switchCategory('read_chapter')">篇章朗读</button>
                  <button class="eval-type-tab ${this.activeCategory==='read_word'?'active':''}"
                    onclick="StudentEvaluateView.switchCategory('read_word')">单词朗读</button>
                </div>
              </div>

              <!-- 任务文本 -->
              <div class="eval-section">
                <div class="eval-section-title">任务文本</div>
                <textarea id="refText" class="eval-textarea" readonly
                  placeholder="点击上方题型标签加载老师布置的内容">${escHtml(this.getCurrentText())}</textarea>
                <div id="wordCount" class="eval-word-count">${this.getCurrentText().length} 字符</div>
              </div>

              <!-- 录音控制 -->
              <div class="eval-section">
                <div class="eval-section-title">录音控制</div>
                <div class="eval-record-btns">
                  <button id="btnRecord" class="btn-record" onclick="StudentEvaluateView.toggleRecording()">
                    🎤 开始录音
                  </button>
                  <button id="btnStop" class="btn-stop" style="display:none"
                    onclick="StudentEvaluateView.stopRecordingOnly()">
                    ⏹ 停止录音
                  </button>
                  <button id="btnPlay" class="btn-play" style="display:none"
                    onclick="StudentEvaluateView.playRecording()">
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
                  onclick="StudentEvaluateView.startEvaluationDirectly()">
                  🔍 开始评测
                </button>
              </div>

              <!-- 状态提示 -->
              <div id="evalError" class="eval-error" style="display:none"></div>
              <div id="evalStatus" class="eval-status" style="display:none">评测中...</div>
            </div>
          </aside>

          <!-- 右侧：结果展示面板 -->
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
              <!-- 总分环形图 -->
              <div class="result-total">
                <svg id="scoreRing" width="160" height="160" viewBox="0 0 160 160"></svg>
              </div>
              <!-- 四维度卡片 -->
              <div class="result-dimensions">
                <div class="dim-card"><span class="dim-label">准确度</span><span class="dim-weight">权重50%</span><span id="dimAccuracy" class="dim-score">—</span></div>
                <div class="dim-card"><span class="dim-label">流利度</span><span class="dim-weight">权重30%</span><span id="dimFluency" class="dim-score">—</span></div>
                <div class="dim-card"><span class="dim-label">标准度</span><span class="dim-weight">权重20%</span><span id="dimStandard" class="dim-score">—</span></div>
                <div class="dim-card"><span class="dim-label">完整度</span><span class="dim-weight">综合系数</span><span id="dimIntegrity" class="dim-score">—</span></div>
              </div>
              <!-- 评分公式说明 -->
              <div class="result-formula" id="resultFormula"></div>
              <!-- 逐词分析表 -->
              <div class="result-word-table-wrap" id="resultWordTable"></div>
              <!-- 异常提示 -->
              <div id="resultWarning" class="result-warning" style="display:none"></div>
            </div>
          </section>
        </div>

        <!-- 底部版权 -->
        <footer class="eval-footer">
          copyright © 2026 英语朗读测评系统
        </footer>
      </div>
    `;
    this.audioBufferForPlay = null;
    this.pcm16kData = null;
  },

  // ── 题型切换 ──
  switchCategory(cat) {
    this.activeCategory = cat;
    document.querySelectorAll('.eval-type-tab').forEach(b => b.classList.remove('active'));
    const idx = {read_sentence:0, read_chapter:1, read_word:2}[cat];
    document.querySelectorAll('.eval-type-tab')[idx].classList.add('active');
    const ta = document.getElementById('refText');
    ta.value = this.getCurrentText();
    document.getElementById('wordCount').textContent = ta.value.length + ' 字符';
  },

  getCurrentText() {
    const list = this.contentByCategory?.[this.activeCategory] || [];
    if (list.length === 0) return '';
    const allItems = list.flatMap(a => a.items || []);
    return allItems.join('\n');
  },

  // ── 开始录音 ──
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
      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: { sampleRate: 44100, channelCount: 1, echoCancellation: true }
      });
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
        if (volEl) volEl.style.width = Math.min(100, avg*2) + '%';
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

  // 超时自动停止并评测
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

  // ── 停止录音（不评测）──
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

    // 处理音频数据供试听/评测用
    this.prepareAudioBuffer();
  },

  // 处理录音数据为 pcm16kData 和 audioBufferForPlay
  prepareAudioBuffer() {
    if (this.audioChunks.length === 0) return;
    let totalLen = 0;
    this.audioChunks.forEach(c=> totalLen += c.length);
    const merged = new Float32Array(totalLen);
    let off = 0;
    this.audioChunks.forEach(c=>{ merged.set(c, off); off += c.length; });

    // 44.1k → 16k 重采样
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
    // Float32 → Int16
    const int16 = new Int16Array(resampled.length);
    for (let i=0; i<resampled.length; i++) {
      const s = Math.max(-1, Math.min(1, resampled[i]));
      int16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
    }
    this.pcm16kData = new Uint8Array(int16.buffer);

    // 同时存一份 AudioBuffer 用于试听
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const ab = audioCtx.createBuffer(1, resampled.length, 16000);
    const ch = ab.getChannelData(0);
    for (let i=0; i<resampled.length; i++) ch[i] = resampled[i];
    this.audioBufferForPlay = ab;
  },

  // ── 试听 ──
  playRecording() {
    if (!this.audioBufferForPlay) return;
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const source = audioCtx.createBufferSource();
    source.buffer = this.audioBufferForPlay;
    source.connect(audioCtx.destination);
    source.start();
  },

  // ── 开始评测（手动点击）──
  startEvaluationDirectly() {
    if (!this.pcm16kData || this.pcm16kData.length === 0) {
      this.showMsg('请先录音');
      return;
    }
    document.getElementById('btnPlay').style.display = 'none';
    document.getElementById('btnEvaluate').style.display = 'none';
    document.getElementById('btnRecord').style.display = 'inline-flex';
    this.sendAudioForEvaluation(this.activeCategory);
  },

  // ── 音频处理 + 发送评测 ──
  processAudioAndEvaluate() {
    this.prepareAudioBuffer();
    if (!this.pcm16kData || this.pcm16kData.length === 0) {
      this.showMsg('没有录制到音频');
      this.resetRecordUI();
      return;
    }
    this.sendAudioForEvaluation(this.activeCategory);
  },

  async sendAudioForEvaluation(category) {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}`;
    document.getElementById('evalStatus').style.display = 'block';
    this.hideMsg();

    try {
      this.ws = new WebSocket(wsUrl);
      this.ws.onopen = () => {
        this.ws.send(JSON.stringify({
          type: 'init',
          category: category,
          ent: 'en_vip',
          text: document.getElementById('refText').value,
          aue: 'raw',
          auf: 'audio/L16;rate=16000'
        }));
      };
      this.ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        this.ws.close();
        document.getElementById('evalStatus').style.display = 'none';
        if (msg.type === 'result') {
          this.displayResult(msg.parsed);
          const item = this.items[this.currentIndex];
          if (item) this.saveResult(msg.parsed, item);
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
          if (this.ws && (this.ws.readyState===WebSocket.OPEN || this.ws.readyState===WebSocket.CLOSED)) resolve();
          else setTimeout(check, 50);
        };
        check();
      });
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;

      await new Promise(r=>setTimeout(r, 500));
      const chunkSize = 1280;
      for (let i=0; i<this.pcm16kData.length; i+=chunkSize) {
        const chunk = this.pcm16kData.slice(i, i+chunkSize);
        const base64 = this.arrayBufferToBase64(chunk.buffer);
        const isFirst = i===0;
        const isLast = i+chunkSize >= this.pcm16kData.length;
        this.ws.send(JSON.stringify({
          type: 'audio', data: base64,
          aus: isFirst?1:isLast?4:2,
          status: isLast?2:1
        }));
        await new Promise(r=>setTimeout(r, 30));
      }
    } catch(e) {
      document.getElementById('evalStatus').style.display = 'none';
      this.showMsg('评测失败: '+e.message);
      this.resetRecordUI();
    }
  },

  // ── 展示结果 ──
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

    // 环形图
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

    // 四维度
    document.getElementById('dimAccuracy').textContent = accuracy.toFixed(0);
    document.getElementById('dimFluency').textContent = fluency.toFixed(0);
    document.getElementById('dimStandard').textContent = standard.toFixed(0);
    document.getElementById('dimIntegrity').textContent = integrity.toFixed(0);

    // 公式
    const formulas = {
      read_sentence: '总分 = 准确度×50% + 流利度×30% + 标准度×20%',
      read_chapter: '总分 = 准确度×50% + 流利度×30% + 标准度×20%',
      read_word: '总分 = 准确度×60% + 流利度×20% + 标准度×20%'
    };
    document.getElementById('resultFormula').textContent = formulas[this.activeCategory]||formulas.read_sentence;

    // 逐词分析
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

    // 异常提示
    const warnEl = document.getElementById('resultWarning');
    if (parsed.is_rejected) {
      warnEl.style.display = 'block';
      warnEl.textContent = '⚠️ 评测异常：音频质量较差或无法识别，请重新录音';
    } else {
      warnEl.style.display = 'none';
    }
    this.resetRecordUI();
  },

  async saveResult(parsed, item) {
    try {
      const details = parsed.details ? JSON.stringify(parsed.details) : null;
      await API.post('/api/student/records', {
        item_id: item.id,
        total_score: parsed.total_score,
        accuracy_score: parsed.accuracy_score,
        fluency_score: parsed.fluency_score,
        standard_score: parsed.standard_score,
        integrity_score: parsed.integrity_score,
        is_rejected: parsed.is_rejected?1:0,
        details_json: details
      });
    } catch(e) { console.error('保存结果失败:', e); }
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
