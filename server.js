/**
 * K-Royal Tour 경량 HTTP + SMTP 메일 발송 서버 (네이버 · Gmail · 다음 지원)
 * 실행: d:\92.SW\tour\node.exe server.js (또는 start-smtp.bat)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const net = require('net');
const tls = require('tls');

const PORT = process.env.PORT || 3005;
const ROOT_DIR = __dirname;
const SMTP_CONFIG_FILE = path.join(ROOT_DIR, 'smtp_config.json');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function readSmtpConfig() {
  try {
    if (fs.existsSync(SMTP_CONFIG_FILE)) {
      return JSON.parse(fs.readFileSync(SMTP_CONFIG_FILE, 'utf8'));
    }
  } catch (e) {}
  return {
    provider: 'naver',
    host: 'smtp.naver.com',
    port: 465,
    user: '',
    password: '',
    fromEmail: '',
    fromName: 'K-Royal Tour'
  };
}

function saveSmtpConfig(cfg) {
  fs.writeFileSync(SMTP_CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf8');
}

/**
 * Direct TLS(465) 및 STARTTLS(587) 기반 네이버·Gmail·다음 SMTP 발송 엔진
 */
function sendSmtpMail(options) {
  return new Promise((resolve, reject) => {
    const { host, port, user, password, fromName, subject, html, text } = options;
    const toEmail = String(options.toEmail || '').trim();
    let fromEmail = String(options.fromEmail || '').trim();
    if (!fromEmail || !fromEmail.includes('@')) {
      if (user && user.includes('@')) fromEmail = user;
      else if (host && host.includes('naver')) fromEmail = `${user}@naver.com`;
      else if (host && host.includes('daum')) fromEmail = `${user}@daum.net`;
      else if (host && host.includes('gmail')) fromEmail = `${user}@gmail.com`;
    }

    if (!host || !user || !password) {
      return reject(new Error('SMTP 서버 설정(호스트/계정/비밀번호)이 완료되지 않았습니다. 어드민 9번 메뉴에서 SMTP 계정을 설정해 주세요.'));
    }
    if (!toEmail) {
      return reject(new Error('수신자 이메일 주소가 지정되지 않았습니다.'));
    }

    const hostLow = String(host || '').toLowerCase();
    let portNum = Number(port) || 465;
    if ((hostLow.includes('naver') || hostLow.includes('daum')) && portNum === 587) {
      portNum = 465;
    }
    const isDirectTls = portNum === 465;
    let socket;
    const log = [];
    let isTlsUpgraded = isDirectTls;

    function cleanup() {
      if (socket && !socket.destroyed) {
        try { socket.destroy(); } catch {}
      }
    }

    const timeoutTimer = setTimeout(() => {
      cleanup();
      reject(new Error(`SMTP 연결 시간 초과 (15초): ${log.slice(-3).join(' | ')}`));
    }, 15000);

    let step = 0;
    let buffer = '';

    function handleData(chunk) {
      buffer += chunk;
      const lines = buffer.split('\r\n');
      buffer = lines.pop();

      for (const line of lines) {
        if (!line.trim()) continue;
        log.push(`S: ${line}`);
        const code = line.slice(0, 3);
        const isLastLine = line.charAt(3) === ' ';
        if (!isLastLine && !/^[0-9]{3}/.test(line)) continue;

        if (step === 0 && code === '220') {
          step = 1;
          socket.write('EHLO localhost\r\n');
        } else if (step === 1 && code === '250' && isLastLine) {
          if (!isTlsUpgraded && (portNum === 587 || portNum === 25)) {
            step = 15;
            socket.write('STARTTLS\r\n');
          } else {
            step = 2;
            socket.write('AUTH LOGIN\r\n');
          }
        } else if (step === 15 && code === '220') {
          step = 16;
          isTlsUpgraded = true;
          socket.removeAllListeners('data');
          socket.removeAllListeners('error');
          const secureSocket = tls.connect({ socket, rejectUnauthorized: false }, () => {
            log.push('TLS Established on port 587');
            step = 1;
            secureSocket.write('EHLO localhost\r\n');
          });
          secureSocket.setEncoding('utf8');
          secureSocket.on('data', handleData);
          secureSocket.on('error', (err) => {
            clearTimeout(timeoutTimer);
            cleanup();
            reject(err);
          });
          socket = secureSocket;
          return;
        } else if (step === 2 && code === '334') {
          step = 3;
          socket.write(`${Buffer.from(user).toString('base64')}\r\n`);
        } else if (step === 3 && code === '334') {
          step = 4;
          socket.write(`${Buffer.from(password).toString('base64')}\r\n`);
        } else if (step === 4 && code === '235') {
          step = 5;
          socket.write(`MAIL FROM:<${fromEmail}>\r\n`);
        } else if (step === 5 && code === '250') {
          step = 6;
          socket.write(`RCPT TO:<${toEmail}>\r\n`);
        } else if (step === 6 && code === '250') {
          step = 7;
          socket.write('DATA\r\n');
        } else if (step === 7 && code === '354') {
          step = 8;
          const dateStr = new Date().toUTCString();
          const encodedSubject = `=?UTF-8?B?${Buffer.from(subject || 'K-Royal Tour 안내', 'utf8').toString('base64')}?=`;
          const encodedFromName = `=?UTF-8?B?${Buffer.from(fromName || 'K-Royal Tour', 'utf8').toString('base64')}?=`;
          const mailBody = [
            `From: ${encodedFromName} <${fromEmail}>`,
            `To: <${toEmail}>`,
            `Date: ${dateStr}`,
            `Subject: ${encodedSubject}`,
            'MIME-Version: 1.0',
            'Content-Type: text/html; charset=UTF-8',
            'Content-Transfer-Encoding: base64',
            '',
            Buffer.from(html || text || '', 'utf8').toString('base64'),
            '.',
            ''
          ].join('\r\n');
          socket.write(mailBody);
        } else if (step === 8 && code === '250') {
          step = 9;
          socket.write('QUIT\r\n');
          clearTimeout(timeoutTimer);
          cleanup();
          return resolve({ success: true, message: '이메일이 성공적으로 발송되었습니다.', code });
        } else if (parseInt(code, 10) >= 400) {
          clearTimeout(timeoutTimer);
          cleanup();
          let guide = '';
          if (code === '535') {
            if (hostLow.includes('naver')) {
              guide = ' 👉 [해결방법] 1) mail.naver.com 환경설정 > POP3/IMAP > IMAP/SMTP [사용함] 2) 네이버 2단계 인증 시 16자리 [애플리케이션 비밀번호] 입력';
            } else if (hostLow.includes('gmail') || hostLow.includes('google')) {
              guide = ' 👉 [해결방법] Google 계정 보안 > 2단계 인증 > 16자리 [앱 비밀번호]를 입력해 주세요.';
            } else if (hostLow.includes('daum') || hostLow.includes('hanmail') || hostLow.includes('kakao')) {
              guide = ' 👉 [해결방법] 1) mail.daum.net 환경설정 > IMAP/SMTP [사용함] 2) 카카오계정 [앱 비밀번호]를 입력해 주세요.';
            }
          }
          return reject(new Error(`SMTP 인증/발송 오류 [${code}]: ${line}${guide}`));
        }
      }
    }

    try {
      if (isDirectTls) {
        socket = tls.connect({ host, port: portNum, rejectUnauthorized: false }, () => {
          log.push('Connected direct TLS (port 465)');
        });
      } else {
        socket = net.connect({ host, port: portNum }, () => {
          log.push(`Connected net socket (port ${portNum})`);
        });
      }
    } catch (err) {
      clearTimeout(timeoutTimer);
      return reject(err);
    }

    socket.setEncoding('utf8');
    socket.on('data', handleData);
    socket.on('error', (err) => {
      clearTimeout(timeoutTimer);
      cleanup();
      reject(new Error(`소켓 연결 실패: ${err.message}`));
    });
    socket.on('close', () => {
      clearTimeout(timeoutTimer);
    });
  });
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 1024 * 1024) reject(new Error('Payload too large'));
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(new Error('Invalid JSON'));
      }
    });
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    return res.end();
  }

  const reqUrl = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = reqUrl.pathname;

  // 1. SMTP 설정 조회
  if (pathname === '/api/smtp/config' && req.method === 'GET') {
    const cfg = readSmtpConfig();
    return sendJson(res, 200, { ok: true, config: { ...cfg, password: cfg.password ? '********' : '' } });
  }

  // 2. SMTP 설정 저장
  if (pathname === '/api/smtp/config' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const prev = readSmtpConfig();
      const next = {
        provider: body.provider || prev.provider || 'naver',
        host: (body.host || prev.host || '').trim(),
        port: Number(body.port || prev.port || 465),
        user: (body.user !== undefined ? body.user : prev.user || '').trim(),
        password: (body.password && body.password !== '********') ? body.password.trim() : (prev.password || ''),
        fromEmail: (body.fromEmail !== undefined ? body.fromEmail : prev.fromEmail || '').trim(),
        fromName: (body.fromName || prev.fromName || 'K-Royal Tour').trim()
      };
      saveSmtpConfig(next);
      return sendJson(res, 200, { ok: true, message: 'SMTP 설정이 서버에 저장되었습니다.' });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: e.message });
    }
  }

  // 3. 임시 비밀번호 SMTP 발송
  if (pathname === '/api/smtp/send-temp-password' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const saved = readSmtpConfig();
      const inlineCfg = body.smtpConfig || {};
      const cfg = {
        host: inlineCfg.host || saved.host,
        port: inlineCfg.port || saved.port || 465,
        user: inlineCfg.user || saved.user,
        password: (inlineCfg.password && inlineCfg.password !== '********') ? inlineCfg.password : saved.password,
        fromEmail: inlineCfg.fromEmail || saved.fromEmail,
        fromName: inlineCfg.fromName || saved.fromName || 'K-Royal Tour'
      };

      const toEmail = String(body.toEmail || '').trim();
      const toName = String(body.toName || '고객').trim();
      const tempPassword = String(body.tempPassword || '').trim();
      if (!toEmail || !tempPassword) {
        return sendJson(res, 400, { ok: false, error: '수신자 이메일과 임시 비밀번호가 필요합니다.' });
      }

      const html = `
        <div style="font-family:'Malgun Gothic',Arial,sans-serif;max-width:520px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
          <div style="background:#0f2544;color:#fff;padding:20px 24px;">
            <h2 style="margin:0;font-size:18px;">K-Royal Tour 임시 비밀번호 안내</h2>
          </div>
          <div style="padding:24px;color:#1e293b;font-size:14px;line-height:1.6;">
            <p>안녕하세요, <strong>${toName}</strong>님.</p>
            <p>요청하신 계정의 임시 비밀번호가 아래와 같이 발급되었습니다.</p>
            <div style="margin:18px 0;padding:14px 18px;background:#f0fdfa;border:1px solid #5eead4;border-radius:8px;font-size:18px;font-weight:bold;letter-spacing:2px;text-align:center;color:#0f2544;">
              ${tempPassword}
            </div>
            <p style="font-size:12px;color:#64748b;">로그인 후 보안을 위해 비밀번호를 관리하시기 바랍니다.</p>
          </div>
        </div>
      `;

      const result = await sendSmtpMail({
        ...cfg,
        toEmail,
        subject: '[K-Royal Tour] 임시 비밀번호 안내',
        html
      });
      return sendJson(res, 200, { ok: true, message: result.message });
    } catch (e) {
      return sendJson(res, 500, { ok: false, error: e.message });
    }
  }

  // 4. 테스트 메일 발송
  if (pathname === '/api/smtp/test' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const saved = readSmtpConfig();
      const cfg = {
        host: body.host || saved.host,
        port: body.port || saved.port || 465,
        user: body.user || saved.user,
        password: (body.password && body.password !== '********') ? body.password : saved.password,
        fromEmail: body.fromEmail || saved.fromEmail,
        fromName: body.fromName || saved.fromName || 'K-Royal Tour'
      };
      const toEmail = String(body.testToEmail || cfg.fromEmail || cfg.user || '').trim();
      const result = await sendSmtpMail({
        ...cfg,
        toEmail,
        subject: '[K-Royal Tour] SMTP 메일 발송 테스트 성공',
        html: `<p><strong>${cfg.host}:${cfg.port}</strong> SMTP 연동 테스트가 정상 완료되었습니다.</p>`
      });
      return sendJson(res, 200, { ok: true, message: `[${toEmail}] 테스트 메일 발송 성공!` });
    } catch (e) {
      return sendJson(res, 500, { ok: false, error: e.message });
    }
  }

  // 5. 정적 파일 서빙
  let relPath = pathname === '/' ? '/index.html' : decodeURIComponent(pathname);
  const fullPath = path.join(ROOT_DIR, relPath);
  if (!fullPath.startsWith(ROOT_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not Found');
  }
  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(fullPath).pipe(res);
});

server.listen(PORT, () => {
  console.log(`K-Royal Tour SMTP & Web Server running at http://localhost:${PORT}`);
});
