# MEMORY.md - 英语朗读测评应用

## 项目概述
基于讯飞 ISE API 的英语朗读测评应用。用户在浏览器中朗读英语文本，系统录音后通过 WebSocket 发送到后端，后端代理转发至讯飞 API 进行多维度评分，前端展示评测结果。

## 技术栈
| 层次 | 技术 |
|------|------|
| 后端 | Node.js + Express 4.18 |
| 通信 | WebSocket（ws 8.16），前端 <-> 后端 <-> 讯飞 API |
| 鉴权 | HMAC-SHA256 签名 + Base64 编码 |
| 前端 | 原生 HTML/CSS/JavaScript（无框架） |
| 音频 | Web Audio API 录音 + 手动重采样 + Float32 -> Int16 PCM |
| AI 评测 | 讯飞 ISE API（wss://ise-api.xfyun.cn/v2/open-ise） |
| 配置 | dotenv 环境变量 |

## 项目结构
```
read-evaluation-app/
├── .env                    # 讯飞 API 密钥
├── server.js               # Express + WebSocket 代理
├── start-silent.vbs        # Windows 静默启动
├── public/
│   ├── index.html          # 主页面
│   ├── app.js              # 前端核心逻辑
│   └── style.css           # 样式表
```

## 核心功能
- 评测题型：句子朗读、篇章朗读、单词朗读
- 多维度评分：准确度、流利度、标准度、完整度
- 逐词分析：每个单词得分和状态
- 评分公式：句子朗读 = (准确度×0.6 + 流利度×0.3 + 标准度×0.1) × 完整度/100
- 预设文本：基础/中等/进阶三个难度
- 录音功能：实时音量指示、计时、试听回放

## 注意事项
- 服务默认端口 3456
- .env 包含讯飞 API 凭证，已在 .gitignore 中排除
- start-silent.vbs 用于 Windows 后台无窗口启动
