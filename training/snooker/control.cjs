'use strict';

const fs = require('node:fs');
const path = require('node:path');

const LOGS_DIR = path.join(__dirname, 'logs');
const PAUSE_PATH = path.join(LOGS_DIR, 'PAUSE');
const CMAES_CKPT = path.join(LOGS_DIR, 'cmaes_checkpoint.json');
const LOOP_CKPT = path.join(LOGS_DIR, 'loop_checkpoint.json');

const cmd = (process.argv[2] || 'status').toLowerCase();

fs.mkdirSync(LOGS_DIR, { recursive: true });

if (cmd === 'pause') {
    fs.writeFileSync(PAUSE_PATH, `paused at ${new Date().toISOString()}\n`, 'utf8');
    console.log('[Snooker Control] 已设置暂停标记 (training/snooker/logs/PAUSE)。');
    console.log('                  当前正在跑的这一代/这一轮结束后会自动保存断点并安全退出。');
    console.log('                  恢复命令：node training/snooker/control.cjs resume && node training/snooker/monitor/run_pipeline.cjs --resume');
} else if (cmd === 'resume' || cmd === 'unpause' || cmd === 'clear') {
    if (fs.existsSync(PAUSE_PATH)) {
        fs.unlinkSync(PAUSE_PATH);
        console.log('[Snooker Control] 已清除暂停标记 (training/snooker/logs/PAUSE)。');
    } else {
        console.log('[Snooker Control] 当前没有暂停标记。');
    }
    console.log('                  现在可以继续训练：');
    console.log('                  node training/snooker/monitor/run_pipeline.cjs --resume');
    console.log('                  或：node training/snooker/train_loop.cjs --resume --cma-gens 12 --cma-pop 12 --drills 32 --iters 3 --collect-games 120 --arena-games 120 --threshold 0.55 --workers 11');
} else {
    const paused = fs.existsSync(PAUSE_PATH);
    const cma = fs.existsSync(CMAES_CKPT) ? JSON.parse(fs.readFileSync(CMAES_CKPT, 'utf8')) : null;
    const loop = fs.existsSync(LOOP_CKPT) ? JSON.parse(fs.readFileSync(LOOP_CKPT, 'utf8')) : null;
    console.log(JSON.stringify({
        gameMode: 'snooker',
        pauseFlagActive: paused,
        cmaesCheckpoint: cma ? {
            gen: cma.gen,
            generations: cma.generations,
            overallBestFitness: cma.overallBest?.fitness,
            overallBestGen: cma.overallBest?.gen,
            savedAt: cma.savedAt
        } : null,
        loopCheckpoint: loop
    }, null, 2));
}
