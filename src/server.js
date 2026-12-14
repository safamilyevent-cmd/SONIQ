const express = require('express');
const http = require('http');
const multer = require('multer');
const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

function createServer() {
  return new Promise((resolve, reject) => {
    const app = express();
    const server = http.createServer(app);
    const wss = new WebSocket.Server({ server });
    const root = path.join(process.env.SONIQ_DATA_DIR || path.join(os.homedir(), 'SONIQ'));
    const audioDir = path.join(root, 'audio');
    const dbPath = path.join(root, 'library.json');
    fs.mkdirSync(audioDir, { recursive: true });
    let library = [], folders = ['Отбивки','Конкурсы','Танцы','Выходы','Финалы','Эффекты'], activeIds = [];
    try { const saved = JSON.parse(fs.readFileSync(dbPath, 'utf8')); library = Array.isArray(saved) ? saved : (saved.library || []); if (saved.folders) folders = saved.folders; } catch {}
    const save = () => fs.writeFileSync(dbPath, JSON.stringify({ library, folders }, null, 2));
    const safe = x => ({ id:x.id, name:x.name, folder:x.folder, duration:x.duration, filename:x.filename, size:x.size });
    const broadcast = payload => {
      const data = JSON.stringify(payload);
      for (const client of wss.clients) if (client.readyState === WebSocket.OPEN) client.send(data);
    };
    const upload = multer({
      storage: multer.diskStorage({
        destination: audioDir,
        filename: (req, file, cb) => cb(null, crypto.randomUUID() + path.extname(file.originalname).toLowerCase())
      }),
      limits: { fileSize: 512 * 1024 * 1024 },
      fileFilter: (req, file, cb) => {
        const ext = /\.(mp3|wav|m4a|aac|flac|ogg|opus)$/i.test(file.originalname);
        cb(null, file.mimetype.startsWith('audio/') || ext);
      }
    });

    app.use(express.json({ limit:'2mb' }));
    app.use(express.static(path.join(__dirname, '..', 'public')));
    app.get('/api/info', (req,res) => {
      const addresses = [];
      for (const list of Object.values(os.networkInterfaces())) for (const item of (list || [])) {
        if (item.family === 'IPv4' && !item.internal) addresses.push(item.address);
      }
      res.json({ name:'SONIQ', port:3180, addresses, folders, activeIds, library:library.map(safe) });
    });
    app.get('/api/library', (req,res) => res.json(library.map(safe)));
    app.get('/api/audio/:id', (req,res) => {
      const item = library.find(x => x.id === req.params.id);
      if (!item) return res.sendStatus(404);
      const file = path.join(audioDir, item.filename);
      if (!fs.existsSync(file)) return res.sendStatus(404);
      res.sendFile(file);
    });
    app.post('/api/upload', upload.array('audio', 80), (req,res) => {
      const folder = String(req.body.folder || 'Отбивки').slice(0,80);
      const added = (req.files || []).map(file => {
        const item = { id:crypto.randomUUID(), name:path.parse(file.originalname).name, folder, filename:file.filename, duration:0, size:file.size };
        library.push(item);
        return safe(item);
      });
      save(); broadcast({ type:'library', items:library.map(safe) });
      res.json({ added });
    });
    app.post('/api/folders', (req,res) => {
      const folder = String(req.body.name || '').trim().slice(0,80);
      if (!folder) return res.status(400).json({error:'Введите название категории'});
      if (!folders.includes(folder)) folders.push(folder);
      save(); broadcast({ type:'folders', folders });
      res.json({ folder, folders });
    });
    app.post('/api/state', (req,res) => {
      activeIds = Array.isArray(req.body.activeIds) ? req.body.activeIds.filter(id => typeof id === 'string') : [];
      broadcast({ type:'state', activeIds });
      res.json({ ok:true });
    });
    app.patch('/api/library/:id', (req,res) => {
      const item = library.find(x => x.id === req.params.id);
      if (!item) return res.sendStatus(404);
      if (typeof req.body.name === 'string') item.name = req.body.name.trim().slice(0,120) || item.name;
      if (typeof req.body.folder === 'string') item.folder = req.body.folder.slice(0,80);
      save(); broadcast({ type:'library', items:library.map(safe) }); res.json(safe(item));
    });
    app.delete('/api/library/:id', (req,res) => {
      const index = library.findIndex(x => x.id === req.params.id);
      if (index < 0) return res.sendStatus(404);
      const [item] = library.splice(index,1);
      try { fs.unlinkSync(path.join(audioDir,item.filename)); } catch {}
      save(); broadcast({ type:'library', items:library.map(safe) }); res.sendStatus(204);
    });
    app.post('/api/command', (req,res) => {
      const { action, id, value } = req.body || {};
      if (!['play','stop','stopAll','volume','selectFolder'].includes(action)) return res.status(400).json({error:'Unknown action'});
      broadcast({ type:'command', action, id, value });
      res.json({ ok:true });
    });
    wss.on('connection', socket => {
      socket.send(JSON.stringify({ type:'hello', items:library.map(safe) }));
    });
    server.listen(3180, '0.0.0.0', () => resolve({ close:() => { wss.close(); server.close(); } }));
    server.on('error', reject);
  });
}
module.exports = { createServer };
