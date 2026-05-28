/**
 * 英语朗读测评应用 - 后端服务
 *
 * 功能：
 * 1. 提供静态文件服务（前端页面）
 * 2. 管理员/教师/学生认证
 * 3. 班级、学生、测评 CRUD
 * 4. 教师管理（管理员专用）
 * 5. 接收前端WebSocket连接
 * 6. 代理到讯飞ISE API（处理HMAC-SHA256鉴权）
 * 7. 转发音频数据并返回评测结果
 */

require('dotenv').config();

const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const crypto = require('crypto');
const path = require('path');

// ==================== 配置 ====================
const CONFIG = {
  appId: process.env.XFYUN_APP_ID || '',
  apiKey: process.env.XFYUN_API_KEY || '',
  apiSecret: process.env.XFYUN_API_SECRET || '',
  iseHost: 'ise-api.xfyun.cn',
  isePath: '/v2/open-ise',
  port: process.env.PORT || 3456,
};

// ==================== Express 静态服务 ====================
const app = express();
const server = http.createServer(app);

// 中间件
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ==================== API 路由 ====================

// 原有配置接口（保留）
app.get('/api/config', (req, res) => {
  res.json({
    configured: !!(CONFIG.apiKey && CONFIG.apiSecret && CONFIG.appId),
    appId: CONFIG.appId ? CONFIG.appId.substring(0, 6) + '***' : '',
  });
});

// 新增路由模块
const authRoutes = require('./routes/auth');
const classesRoutes = require('./routes/classes');
const studentsRoutes = require('./routes/students');
const assessmentsRoutes = require('./routes/assessments');
const studentApiRoutes = require('./routes/student-api');

app.use(authRoutes);        // 含 /api/teacher/login, /api/student/login, /api/teachers
app.use(classesRoutes);
app.use(studentsRoutes);
app.use(assessmentsRoutes);
app.use(studentApiRoutes);

// SPA fallback：非 API 路径统一返回 index.html
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'Not found' });
  }
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ==================== 鉴权工具函数 ====================

function generateAuthParams() {
  const date = new Date().toUTCString();
  const requestLine = `GET ${CONFIG.isePath} HTTP/1.1`;
  const signatureOrigin = `host: ${CONFIG.iseHost}\ndate: ${date}\n${requestLine}`;
  const signatureSha = crypto
    .createHmac('sha256', CONFIG.apiSecret)
    .update(signatureOrigin)
    .digest();
  const signature = signatureSha.toString('base64');
  const authorizationOrigin = `api_key="${CONFIG.apiKey}",algorithm="hmac-sha256",headers="host date request-line",signature="${signature}"`;
  const authorization = Buffer.from(authorizationOrigin).toString('base64');
  const params = new URLSearchParams({
    host: CONFIG.iseHost,
    date: date,
    authorization: authorization,
  });
  return params.toString();
}

// ==================== WebSocket 代理 ====================

const wss = new WebSocket.Server({ server });

wss.on('connection', (clientWs) => {
  console.log('[前端] 客户端已连接');

  let xfyunWs = null;
  let resultSent = false;
  let resultData = null;
  let pendingFrames = [];
  let firstFrameSent = false;

  clientWs.on('message', async (message) => {
    try {
      const msg = JSON.parse(message.toString());

      switch (msg.type) {
        case 'init':
          await initXfyunConnection(clientWs, msg);
          break;

        case 'audio':
          if (xfyunWs && xfyunWs.readyState === WebSocket.OPEN) {
            sendAudioFrame(msg);
          } else {
            console.warn('[音频] 讯飞连接未就绪，暂存音频帧');
            pendingFrames.push(msg);
          }
          break;

        default:
          console.warn('[未知消息类型]', msg.type);
      }
    } catch (err) {
      console.error('[消息处理错误]', err);
      clientWs.send(JSON.stringify({
        type: 'error',
        message: '消息处理失败: ' + err.message,
      }));
    }
  });

  clientWs.on('close', () => {
    console.log('[前端] 客户端断开');
    if (xfyunWs) {
      try { xfyunWs.close(1000); } catch (e) {}
    }
  });

  clientWs.on('error', (err) => {
    console.error('[前端] 连接错误:', err.message);
  });

  async function initXfyunConnection(clientWs, initMsg) {
    const { category, ent, text, aue, auf } = initMsg;

    if (!CONFIG.apiKey || !CONFIG.apiSecret) {
      clientWs.send(JSON.stringify({
        type: 'error',
        message: '请先配置讯飞API凭证（API Key / API Secret）',
      }));
      return;
    }

    try {
      const authParams = generateAuthParams();
      const wsUrl = `wss://${CONFIG.iseHost}${CONFIG.isePath}?${authParams}`;

      console.log('[讯飞] 正在建立连接...');

      xfyunWs = new WebSocket(wsUrl);

      xfyunWs.on('open', () => {
        console.log('[讯飞] 连接成功');

        const ssbFrame = {
          common: { app_id: CONFIG.appId },
          business: {
            sub: 'ise',
            ent: ent || 'en_vip',
            category: category || 'read_sentence',
            aue: aue || 'raw',
            auf: auf || 'audio/L16;rate=16000',
            cmd: 'ssb',
            text: '\uFEFF' + text,
            tte: 'utf-8',
            ttp_skip: true,
            rst: 'entirety',
            ise_unite: '1',
            extra_ability: 'multi_dimension',
          },
          data: { status: 0 },
        };

        xfyunWs.send(JSON.stringify(ssbFrame));
        firstFrameSent = true;
        console.log('[讯飞] 已发送SSB参数帧');

        flushPendingFrames();
      });

      xfyunWs.on('message', (data) => {
        try {
          const response = JSON.parse(data.toString());
          console.log('[讯飞响应] code:', response.code, 'status:', response.data?.status);

          if (response.code !== 0) {
            console.error('[讯飞错误]', response.code, response.message);
            clientWs.send(JSON.stringify({
              type: 'error',
              code: response.code,
              message: `讯飞API错误: ${response.message} (${response.code})`,
            }));
            return;
          }

          if (response.data && response.data.data) {
            const xmlStr = Buffer.from(response.data.data, 'base64').toString('utf-8');
            resultData = xmlStr;

            if (response.data.status === 2) {
              resultSent = true;
              const parsed = parseXmlResult(xmlStr, initMsg.category, initMsg.ent);
              clientWs.send(JSON.stringify({
                type: 'result',
                raw: xmlStr,
                parsed: parsed,
              }));
              console.log('[讯飞] 评测完成，结果已发送');
            }
          }
        } catch (err) {
          console.error('[讯飞消息解析错误]', err);
        }
      });

      xfyunWs.on('error', (err) => {
        console.error('[讯飞] WebSocket错误:', err.message);
        clientWs.send(JSON.stringify({
          type: 'error',
          message: '讯飞API连接错误: ' + err.message,
        }));
      });

      xfyunWs.on('close', (code, reason) => {
        console.log('[讯飞] 连接关闭, code:', code);
        if (!resultSent && xfyunWs) {
          if (resultData) {
            const parsed = parseXmlResult(resultData, initMsg.category, initMsg.ent);
            clientWs.send(JSON.stringify({
              type: 'result',
              raw: resultData,
              parsed: parsed,
            }));
          } else {
            clientWs.send(JSON.stringify({
              type: 'error',
              message: '评测会话提前结束，未收到结果',
            }));
          }
        }
      });

    } catch (err) {
      console.error('[初始化失败]', err);
      clientWs.send(JSON.stringify({
        type: 'error',
        message: '初始化失败: ' + err.message,
      }));
    }
  }

  function sendAudioFrame(msg) {
    if (!xfyunWs || xfyunWs.readyState !== WebSocket.OPEN) return;
    const { data, aus, status } = msg;
    const frame = {
      business: { cmd: 'auw', aus: aus || 1 },
      data: { status: status || 1, data: data },
    };
    xfyunWs.send(JSON.stringify(frame));
  }

  function flushPendingFrames() {
    if (pendingFrames.length === 0) return;
    console.log(`[音频] 发送暂存的 ${pendingFrames.length} 帧`);
    const frames = [...pendingFrames];
    pendingFrames = [];
    frames.forEach(msg => sendAudioFrame(msg));
  }
});

// ==================== XML结果解析 ====================

function parseXmlResult(xmlStr, category, ent) {
  const result = {
    total_score: 0,
    accuracy_score: 0,
    fluency_score: 0,
    integrity_score: 0,
    standard_score: 0,
    is_rejected: false,
    except_info: '',
    word_count: 0,
    sentences: [],
    words: [],
    details: [],
  };

  try {
    const getAttr = (str, attr) => {
      const regex = new RegExp(`${attr}="([^"]*)"`, 'i');
      const match = str.match(regex);
      return match ? match[1] : '';
    };

    const rootMatch = xmlStr.match(/<read_sentence[^>]*>([\s\S]*?)<\/read_sentence>/) ||
                      xmlStr.match(/<read_chapter[^>]*>([\s\S]*?)<\/read_chapter>/) ||
                      xmlStr.match(/<read_word[^>]*>([\s\S]*?)<\/read_word>/);

    if (rootMatch) {
      const rootTag = rootMatch[0];

      result.total_score = parseFloat(getAttr(rootTag, 'total_score')) || 0;
      result.accuracy_score = parseFloat(getAttr(rootTag, 'accuracy_score')) || 0;
      result.fluency_score = parseFloat(getAttr(rootTag, 'fluency_score')) || 0;
      result.integrity_score = parseFloat(getAttr(rootTag, 'integrity_score')) || 0;
      result.standard_score = parseFloat(getAttr(rootTag, 'standard_score')) || 0;
      result.is_rejected = getAttr(rootTag, 'is_rejected') === 'true';
      result.except_info = getAttr(rootTag, 'except_info') || '';
      result.word_count = parseInt(getAttr(rootTag, 'word_count')) || 0;

      const innerXml = rootMatch[1];

      const sentenceRegex = /<sentence[^>]*>([\s\S]*?)<\/sentence>/gi;
      let sentenceMatch;
      let sentenceIdx = 0;

      while ((sentenceMatch = sentenceRegex.exec(innerXml)) !== null) {
        const sentenceTag = sentenceMatch[0];
        const sentenceContent = sentenceMatch[1];

        const sentence = {
          index: parseInt(getAttr(sentenceTag, 'index')) || sentenceIdx,
          content: sentenceContent,
          total_score: parseFloat(getAttr(sentenceTag, 'total_score')) || 0,
          accuracy_score: parseFloat(getAttr(sentenceTag, 'accuracy_score')) || 0,
          fluency_score: parseFloat(getAttr(sentenceTag, 'fluency_score')) || 0,
          integrity_score: parseFloat(getAttr(sentenceTag, 'integrity_score')) || 0,
          standard_score: parseFloat(getAttr(sentenceTag, 'standard_score')) || 0,
          words: [],
        };

        const wordRegex = /<word[^>]*>([\s\S]*?)<\/word>/gi;
        let wordMatch;

        while ((wordMatch = wordRegex.exec(sentenceContent)) !== null) {
          const wordTag = wordMatch[0];
          const wordContent = wordMatch[1];

          const word = {
            content: getAttr(wordTag, 'content') || '',
            total_score: parseFloat(getAttr(wordTag, 'total_score') || '0'),
            dp_message: parseInt(getAttr(wordTag, 'dp_message') || '0'),
            index: parseInt(getAttr(wordTag, 'index') || '0'),
            global_index: parseInt(getAttr(wordTag, 'global_index') || '0'),
            property: getAttr(wordTag, 'property') || '',
            sylls: [],
            phones: [],
          };

          const syllRegex = /<syll[^>]*>([\s\S]*?)<\/syll>/gi;
          let syllMatch;
          while ((syllMatch = syllRegex.exec(wordContent)) !== null) {
            word.sylls.push({
              content: getAttr(syllMatch[0], 'content') || '',
              syll_score: parseFloat(getAttr(syllMatch[0], 'syll_score') || '0'),
              syll_accent: getAttr(syllMatch[0], 'syll_accent') || '0',
              serr_msg: getAttr(syllMatch[0], 'serr_msg') || '0',
            });
          }

          const phoneRegex = /<phone[^>]*\/>/gi;
          let phoneMatch;
          while ((phoneMatch = phoneRegex.exec(wordContent)) !== null) {
            word.phones.push({
              content: getAttr(phoneMatch[0], 'content') || '',
              dp_message: parseInt(getAttr(phoneMatch[0], 'dp_message') || '0'),
            });
          }

          sentence.words.push(word);
          result.words.push(word);

          const dpMsg = parseInt(getAttr(wordTag, 'dp_message') || '0');
          let dpText = '';
          if (dpMsg === 16) dpText = '漏读';
          else if (dpMsg === 32) dpText = '增读';
          else if (dpMsg === 64) dpText = '回读';
          else if (dpMsg === 128) dpText = '替换';

          result.details.push({
            type: 'word',
            content: word.content,
            score: word.total_score,
            dp_message: dpMsg,
            dp_text: dpText,
            syll_count: word.sylls.length,
          });
        }

        result.sentences.push(sentence);
        sentenceIdx++;
      }
    }

    if (result.words.length === 0) {
      const wordRegex = /<word[^>]*>([\s\S]*?)<\/word>/gi;
      let wordMatch;
      while ((wordMatch = wordRegex.exec(xmlStr)) !== null) {
        const wordTag = wordMatch[0];
        result.words.push({
          content: getAttr(wordTag, 'content') || '',
          total_score: parseFloat(getAttr(wordTag, 'total_score') || '0'),
          dp_message: parseInt(getAttr(wordTag, 'dp_message') || '0'),
        });

        result.details.push({
          type: 'word',
          content: getAttr(wordTag, 'content') || '',
          score: parseFloat(getAttr(wordTag, 'total_score') || '0'),
          dp_message: parseInt(getAttr(wordTag, 'dp_message') || '0'),
          dp_text: (() => {
            const dp = parseInt(getAttr(wordTag, 'dp_message') || '0');
            if (dp === 16) return '漏读';
            if (dp === 32) return '增读';
            if (dp === 64) return '回读';
            if (dp === 128) return '替换';
            return '';
          })(),
          syll_count: 0,
        });
      }
    }
  } catch (err) {
    console.error('[XML解析错误]', err);
    result.parse_error = err.message;
  }

  return result;
}

// ==================== 启动服务 ====================
server.listen(CONFIG.port, '0.0.0.0', () => {
  console.log('============================================');
  console.log('  英语朗读测评应用 - 服务已启动');
  console.log('============================================');
  console.log(`  访问地址: http://localhost:${CONFIG.port}`);
  console.log(`  教师后台: http://localhost:${CONFIG.port}/teacher/login`);
  console.log(`  学生入口: http://localhost:${CONFIG.port}/student/login`);
  console.log(`  讯飞API: ${CONFIG.apiKey ? '已配置 ✓' : '未配置 ✗'}`);
  console.log('============================================');
});
