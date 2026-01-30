const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

// --- ASSETS ---
const ASSETS = [
    'img/5.png', 'img/6.png', 'img/7.png', 'img/8.png', 
    'img/image_4.png', 'img/image_0.png', 'img/image_1.png', 'img/image_2.png', 'img/image_3.png'
];
const BASE_COLOR = '#c1fd5b';

// --- SETTINGS (TIME BASED) ---
// Kecepatan sekarang dihitung per DETIK, bukan per frame.
// Nilai ini sudah dikalibrasi agar enak di Mobile & Desktop.
const BASE_SWING_SPEED = 1.8; // Radian per detik (Base speed)
const SPEED_INC_PER_SCORE = 0.05; // Penambahan kecepatan per score
const MAX_SWING_SPEED = 3.5; // Batas maksimum ngebut

const GRAVITY = 1500; // Pixel per detik kuadrat (Berat gravitasi)
const DROP_VELOCITY_START = 0; 

let blockSize = 70; 

// --- BLOCK TYPES ---
const BLOCK_TYPES = {
    NORMAL: { color: null, label: '' },
    ICE: { color: 'rgba(0, 255, 255, 0.4)', label: '🧊 ICE' }, 
    HEAVY: { color: 'rgba(100, 100, 100, 0.6)', label: '🪨 HEAVY' }, 
    MAGNET: { color: 'rgba(200, 0, 255, 0.4)', label: '🧲 MAGNET' }, 
    EXPLOSIVE: { color: 'rgba(255, 50, 50, 0.5)', label: '💣 TNT' } 
};

// --- AUDIO SYSTEM ---
const AudioSys = {
    ctx: null,
    init: function() {
        if (!this.ctx) {
            this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        }
    },
    playTone: function(freq, type, duration, vol = 0.1) {
        if (!this.ctx) return;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
        gain.gain.setValueAtTime(vol, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + duration);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start();
        osc.stop(this.ctx.currentTime + duration);
    },
    playDrop: function() { this.playTone(150, 'triangle', 0.1, 0.05); },
    playHeavyDrop: function() { this.playTone(100, 'sawtooth', 0.2, 0.1); },
    playLand: function() { this.playTone(80, 'square', 0.15, 0.1); },
    playIceSlip: function() { this.playTone(600, 'sine', 0.5, 0.05); },
    playExplosion: function() { 
        this.playTone(50, 'sawtooth', 0.5, 0.5); 
        setTimeout(() => this.playTone(40, 'square', 0.5, 0.3), 100);
    },
    playPerfect: function(combo) { 
        let freq = 600 + (combo * 100);
        this.playTone(freq, 'sine', 0.4, 0.1);
        setTimeout(() => this.playTone(freq * 1.5, 'sine', 0.4, 0.05), 50);
    },
    playGameOver: function() {
        this.playTone(300, 'sawtooth', 0.3, 0.1);
        setTimeout(() => this.playTone(250, 'sawtooth', 0.3, 0.1), 200);
        setTimeout(() => this.playTone(200, 'sawtooth', 0.6, 0.1), 400);
    }
};

// --- GLOBAL VARIABLES ---
let lastTime = 0; // Untuk Delta Time
let cameraY = 0;       
let targetCameraY = 0; 
let screenShake = 0; 
let windForce = 0; 

let agentName = ""; 
let score = 0;
let highScore = 0; 
let combo = 0; 
let isPlaying = false;
let isGameOver = false;
let stack = [];
let currentBlock = null;
let floatingTexts = []; 
let particles = []; 
let loadedImages = {};
let imagesLoadedCount = 0;

function preloadImages() {
    ASSETS.forEach(src => {
        const img = new Image();
        img.src = src;
        img.onload = () => imagesLoadedCount++;
        loadedImages[src] = img;
    });
}
preloadImages();

function loadHighScore() {
    const saved = localStorage.getItem('symbiotic_highscore');
    if (saved) {
        highScore = parseInt(saved);
        document.getElementById('highscore').innerText = highScore;
        document.getElementById('final-best').innerText = highScore;
    }
}

function saveHighScore() {
    if (score > highScore) {
        highScore = score;
        localStorage.setItem('symbiotic_highscore', highScore);
        document.getElementById('highscore').innerText = highScore;
    }
    document.getElementById('final-best').innerText = highScore;
}

// --- PARTICLE ---
class Particle {
    constructor(x, y, color, speed) {
        this.x = x;
        this.y = y;
        this.color = color;
        this.angle = Math.random() * Math.PI * 2;
        this.speed = Math.random() * speed + 50; // Speed in px/sec
        this.vx = Math.cos(this.angle) * this.speed;
        this.vy = Math.sin(this.angle) * this.speed;
        this.life = 1.0; 
        this.decay = Math.random() * 1.5 + 0.5; // Decay per sec
    }
    update(dt) {
        this.x += this.vx * dt;
        this.y += this.vy * dt;
        this.life -= this.decay * dt;
    }
    draw() {
        ctx.globalAlpha = Math.max(0, this.life);
        ctx.fillStyle = this.color;
        ctx.fillRect(this.x, this.y + cameraY, 4, 4); 
        ctx.globalAlpha = 1.0;
    }
}

function createExplosion(x, y, color = '#c1fd5b', count = 20) {
    for (let i = 0; i < count; i++) {
        particles.push(new Particle(x, y, color, 100));
    }
}

// --- FLOATING TEXT ---
class FloatingText {
    constructor(x, y, text, color) {
        this.x = x;
        this.y = y;
        this.text = text;
        this.color = color;
        this.life = 1.0; 
        this.velocityY = -100; // px/sec ke atas
    }
    update(dt) {
        this.y += this.velocityY * dt;
        this.life -= 1.0 * dt; 
    }
    draw() {
        if (this.life > 0) {
            ctx.save();
            ctx.globalAlpha = this.life;
            ctx.fillStyle = this.color;
            ctx.font = "bold 24px 'Orbitron', sans-serif";
            ctx.shadowColor = this.color;
            ctx.shadowBlur = 10;
            ctx.textAlign = "center";
            ctx.fillText(this.text, this.x, this.y + cameraY);
            ctx.restore();
        }
    }
}

// --- BLOCK CLASS ---
class Block {
    constructor(x, y, isStatic = false) {
        this.w = blockSize;
        this.h = blockSize;
        this.x = x;
        this.y = y; 
        this.isStatic = isStatic;
        this.textureKey = ASSETS[Math.floor(Math.random() * ASSETS.length)];
        
        this.type = BLOCK_TYPES.NORMAL;
        
        if (!isStatic && stack.length > 2) { 
            let rand = Math.random();
            if (score > 30 && rand < 0.15) this.type = BLOCK_TYPES.EXPLOSIVE;
            else if (score > 20 && rand < 0.3) this.type = BLOCK_TYPES.ICE;
            else if (score > 10 && rand < 0.5) this.type = BLOCK_TYPES.HEAVY;
            else if (score > 5 && rand < 0.6) this.type = BLOCK_TYPES.MAGNET;
        }

        if (this.type !== BLOCK_TYPES.NORMAL && !isStatic) {
             floatingTexts.push(new FloatingText(canvas.width/2, 150, this.type.label, '#fff'));
        }

        this.angle = 0;
        
        // --- LOGIKA SPEED BARU (Time Based) ---
        let base = BASE_SWING_SPEED + (score * SPEED_INC_PER_SCORE);
        this.swingSpeed = Math.min(base, MAX_SWING_SPEED);

        // Mobile Boost: Layar kecil butuh ayunan lebih cepat agar tidak terlihat lelet
        if (window.innerWidth < 600) {
            this.swingSpeed *= 1.3; // Boost 30% speed di Mobile
        }

        this.anchorX = canvas.width / 2;
        this.dropVelocity = DROP_VELOCITY_START; // Kecepatan jatuh (px/sec)
        this.isDropping = false;
        this.slideSpeed = 0;
    }

    update(dt) {
        // Logika Tergelincir (ICE)
        if (this.isStatic) {
            if (this.slideSpeed !== 0) {
                this.x += this.slideSpeed * dt * 60; // Normalize ke 60fps scale
                let topBlock = stack[stack.indexOf(this) - 1]; 
                if (topBlock) {
                    if (this.x > topBlock.x + topBlock.w || this.x + this.w < topBlock.x) {
                        this.isStatic = false; 
                        this.isDropping = true;
                        this.dropVelocity = 200; // Push down
                    }
                }
            }
            return;
        }

        if (this.isDropping) {
            // GRAVITY SYSTEM
            let gravityMult = (this.type === BLOCK_TYPES.HEAVY) ? 2.0 : 1.0;
            this.dropVelocity += GRAVITY * gravityMult * dt; 
            this.y += this.dropVelocity * dt;
            
            let topBlock = stack[stack.length - 1];
            let groundLevel = canvas.height - 80;
            let targetY = topBlock ? topBlock.y - this.h : groundLevel - this.h;

            if (this.y >= targetY) {
                // Game Over Check (Toleransi kelebihan jatuh)
                if (this.y > targetY + this.h) {
                     endGame();
                     return;
                }
                this.y = targetY; 
                this.checkLanding(topBlock);
            }
        } else {
            // SWING SYSTEM
            let currentSwingSpeed = this.swingSpeed;
            
            // Glitch Hazard
            if (score > 20 && Math.random() < 0.02) {
                currentSwingSpeed *= (Math.random() < 0.5 ? 2.0 : 0.5); 
            }

            this.angle += currentSwingSpeed * dt; // Angle changes per second
            
            // Wind Hazard
            let windOffset = 0;
            if (score > 10) {
                windForce = Math.sin(Date.now() / 1000) * (score * 0.5); 
                windOffset = windForce; 
            }

            let swingRange = (canvas.width / 2) - (this.w * 1.5);
            this.x = this.anchorX + Math.sin(this.angle) * swingRange + windOffset;
            
            let topY = stack.length > 0 ? stack[stack.length-1].y : (canvas.height - 80);
            let hoverDistance = blockSize * 3.5; 
            this.y = topY - hoverDistance;
        }
    }

    checkLanding(topBlock) {
        let landed = false;
        let isPerfect = false; 
        
        if (!topBlock) {
            landed = true; 
            isPerfect = true; 
        } else {
            let blockRight = this.x + this.w;
            let blockLeft = this.x;
            let targetRight = topBlock.x + topBlock.w;
            let targetLeft = topBlock.x;
            
            let overlap = (blockRight > targetLeft + 2) && (blockLeft < targetRight - 2);
            
            if (overlap) {
                landed = true;
                let diff = this.x - topBlock.x;
                
                let perfectThreshold = (this.type === BLOCK_TYPES.MAGNET) ? 15 : 3;
                
                if (Math.abs(diff) < perfectThreshold) {
                    isPerfect = true;
                    this.x = topBlock.x; 
                } else {
                    if (this.type === BLOCK_TYPES.ICE) {
                        AudioSys.playIceSlip();
                        this.slideSpeed = (diff > 0) ? 2 : -2; 
                        floatingTexts.push(new FloatingText(this.x + this.w/2, this.y, "SLIPPING!", "#0ff"));
                    }
                    if (this.type === BLOCK_TYPES.EXPLOSIVE) {
                        AudioSys.playExplosion();
                        createExplosion(this.x + this.w/2, this.y + this.h, '#ff0000', 50);
                        screenShake = 20;
                        endGame(); 
                        return;
                    }
                }
            }
        }

        if (landed) {
            this.isStatic = true;
            this.isDropping = false;
            
            let particleColor = (this.type === BLOCK_TYPES.EXPLOSIVE) ? '#ff0000' : 
                                (this.type === BLOCK_TYPES.ICE) ? '#0ff' : '#c1fd5b';
                                
            createExplosion(this.x + this.w/2, this.y + this.h, particleColor, isPerfect ? 20 : 8);
            
            if (isPerfect) {
                combo++; 
                score += (1 + combo);
                AudioSys.playPerfect(combo);
                screenShake = 3;

                let txt = combo > 1 ? `PERFECT x${combo}!` : `PERFECT!`;
                floatingTexts.push(new FloatingText(this.x + this.w/2, this.y, txt, '#c1fd5b'));
            } else {
                combo = 0; 
                score++;   
                AudioSys.playLand();
                screenShake = 8; 

                if (topBlock && this.slideSpeed === 0) {
                    let diff = this.x - topBlock.x;
                    let snapRange = (this.type === BLOCK_TYPES.MAGNET) ? 25 : 15;
                    if (Math.abs(diff) < snapRange) this.x = topBlock.x; 
                }
                
                if (this.slideSpeed === 0) {
                    floatingTexts.push(new FloatingText(this.x + this.w/2, this.y, `+1`, '#aaaaaa'));
                }
            }

            stack.push(this);
            updateScore();
            
            if (stack.length > 1) {
                let idealVisualY = canvas.height * 0.75;
                targetCameraY = idealVisualY - this.y;
            } else {
                targetCameraY = 0;
            }

            spawnBlock();
        } else {
            endGame();
        }
    }

    draw() {
        let drawY = this.y + cameraY;
        if (drawY > canvas.height + 200 || drawY < -500) return;

        if (!this.isStatic && !this.isDropping) {
            ctx.beginPath();
            ctx.moveTo(this.anchorX, drawY - 1000); 
            ctx.lineTo(this.x + this.w / 2, drawY);
            ctx.strokeStyle = 'rgba(193, 253, 91, 0.4)';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            
            if (windForce !== 0) {
                ctx.fillStyle = '#fff';
                ctx.font = '10px Arial';
                ctx.fillText(windForce > 0 ? '>>' : '<<', this.x + this.w/2, drawY - 50);
            }
        }

        if (loadedImages[this.textureKey] && imagesLoadedCount >= ASSETS.length) {
            ctx.drawImage(loadedImages[this.textureKey], this.x, drawY, this.w, this.h);
        } else {
            ctx.fillStyle = BASE_COLOR;
            ctx.fillRect(this.x, drawY, this.w, this.h);
        }

        if (this.type.color) {
            ctx.fillStyle = this.type.color;
            ctx.fillRect(this.x, drawY, this.w, this.h);
        }

        if (this.type === BLOCK_TYPES.EXPLOSIVE) {
             ctx.strokeStyle = '#ff0000'; 
             ctx.lineWidth = 3;
        } else if (this.isStatic && combo > 2 && stack.indexOf(this) > stack.length - combo) {
             ctx.strokeStyle = '#ffffff'; 
             ctx.lineWidth = 2;
        } else {
             ctx.strokeStyle = 'rgba(255,255,255,0.2)';
             ctx.lineWidth = 1;
        }
        ctx.strokeRect(this.x, drawY, this.w, this.h);
        
        if (this.type !== BLOCK_TYPES.NORMAL) {
            ctx.fillStyle = '#fff';
            ctx.font = '20px Arial';
            ctx.textAlign = 'center';
            let icon = this.type.label.split(' ')[0]; 
            ctx.fillText(icon, this.x + this.w/2, drawY + this.h/1.5);
        }
    }

    drop() {
        if (!this.isDropping && !this.isStatic) {
            this.isDropping = true;
            if (this.type === BLOCK_TYPES.HEAVY) {
                AudioSys.playHeavyDrop();
            } else {
                AudioSys.playDrop();
            }
        }
    }
}

// --- FUNCTIONS ---

function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    
    // Zoom out lebih jauh di mobile agar field of view luas
    blockSize = Math.min(Math.max(canvas.width * 0.13, 45), 90); 
    
    if(currentBlock) currentBlock.anchorX = canvas.width / 2;
}

function spawnBlock() {
    currentBlock = new Block(canvas.width / 2, 0); 
}

function updateScore() {
    document.getElementById('score').innerText = score;
    document.getElementById('final-score').innerText = score;
}

function startGame() {
    const nameInput = document.getElementById('agent-name');
    const nameValue = nameInput.value.trim();

    if (nameValue === "") {
        alert("ACCESS DENIED: Please enter Agent Name to proceed.");
        nameInput.focus();
        return;
    }

    AudioSys.init(); 
    agentName = nameValue;
    loadHighScore(); 

    stack = [];
    particles = [];
    score = 0;
    combo = 0;
    cameraY = 0;
    targetCameraY = 0;
    floatingTexts = [];
    windForce = 0;
    lastTime = performance.now(); // Reset time
    
    isPlaying = true;
    isGameOver = false;
    updateScore();
    
    document.getElementById('start-screen').classList.add('hidden');
    document.getElementById('game-over-screen').classList.add('hidden');
    
    spawnBlock();
    loop(performance.now());
}

function endGame() {
    isPlaying = false;
    isGameOver = true;
    AudioSys.playGameOver(); 
    saveHighScore(); 
    document.getElementById('final-agent-name').innerText = agentName;
    document.getElementById('game-over-screen').classList.remove('hidden');
}

function backToMenu() {
    isPlaying = false;
    isGameOver = false;
    score = 0;
    combo = 0;
    agentName = "";
    windForce = 0;
    updateScore(); 
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    document.getElementById('game-over-screen').classList.add('hidden');
    document.getElementById('start-screen').classList.remove('hidden');
    document.getElementById('agent-name').value = ""; 
    loadHighScore(); 
}

function shareToX() {
    const text = `Agent ${agentName} just scored ${score} points in CityBlox Symbiotic! My Best: ${highScore}. I survived Ice, TNT, and Wind! 🏗️🌪️💣 #SymbioticBlox`;
    const url = "https://symbiotic.fi"; 
    const twitterUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
    window.open(twitterUrl, '_blank');
}

// --- GAME LOOP (WITH DELTA TIME) ---
function loop(timestamp) {
    if (!isPlaying) return;

    // Hitung Delta Time (dt) dalam detik
    let dt = (timestamp - lastTime) / 1000;
    lastTime = timestamp;

    // Batasi dt jika tab tidak aktif atau lag parah (max 0.1s)
    if (dt > 0.1) dt = 0.1; 

    // Screen Shake Logic
    let shakeX = 0;
    let shakeY = 0;
    if (screenShake > 0) {
        shakeX = (Math.random() - 0.5) * screenShake;
        shakeY = (Math.random() - 0.5) * screenShake;
        screenShake -= 30 * dt; // Kurangi shake seiring waktu
    }

    ctx.save(); 
    ctx.translate(shakeX, shakeY); 
    ctx.clearRect(-shakeX, -shakeY, canvas.width, canvas.height); 

    // Smooth Camera
    cameraY += (targetCameraY - cameraY) * 5 * dt; // Lerp with dt

    // Text Hazard
    if (windForce !== 0) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
        ctx.font = 'bold 80px Orbitron';
        ctx.textAlign = 'center';
        ctx.fillText("HIGH WIND", canvas.width/2, canvas.height/2);
    }

    // Ground
    let groundBaseY = canvas.height - 80; 
    let groundDrawY = groundBaseY + cameraY;
    if (groundDrawY > -500) { 
        let gradient = ctx.createLinearGradient(0, groundDrawY, 0, groundDrawY + 300);
        gradient.addColorStop(0, BASE_COLOR);
        gradient.addColorStop(1, 'transparent');
        ctx.fillStyle = gradient;
        ctx.globalAlpha = 0.15;
        ctx.fillRect(0, groundDrawY, canvas.width, 300);
        ctx.globalAlpha = 1.0;
        ctx.fillStyle = BASE_COLOR;
        ctx.fillRect(0, groundDrawY, canvas.width, 3);
    }

    // Update & Draw Stack
    stack.forEach(block => {
        // Block update (untuk efek slide ice, dll jika ada animasi statis)
        // Kita panggil update(dt) juga jika perlu logika di masa depan
        block.draw(); 
        // Khusus Ice yang statis tapi sliding, kita panggil update
        if (block.isStatic && block.slideSpeed !== 0) block.update(dt);
    });

    // Particles
    for (let i = particles.length - 1; i >= 0; i--) {
        particles[i].update(dt);
        particles[i].draw();
        if (particles[i].life <= 0) particles.splice(i, 1);
    }

    // Active Block
    if (currentBlock) {
        currentBlock.update(dt);
        currentBlock.draw();
    }
    
    // Floating Texts
    for (let i = floatingTexts.length - 1; i >= 0; i--) {
        floatingTexts[i].update(dt);
        floatingTexts[i].draw();
        if (floatingTexts[i].life <= 0) floatingTexts.splice(i, 1);
    }

    ctx.restore(); 
    
    requestAnimationFrame(loop);
}

// --- MODAL EVENT LISTENERS ---
const guideBtn = document.getElementById('guide-btn');
const guideModal = document.getElementById('guide-modal');
const closeGuideBtn = document.getElementById('close-guide-btn');

guideBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    guideModal.classList.remove('hidden');
});

closeGuideBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    guideModal.classList.add('hidden');
});

guideModal.addEventListener('click', (e) => {
    if (e.target === guideModal) {
        guideModal.classList.add('hidden');
    }
});

// Input Handling
function handleInput(e) {
    if (e.target.closest('#guide-modal') || e.target.tagName === 'BUTTON' || e.target.tagName === 'INPUT') return; 
    if (e.type === 'touchstart') e.preventDefault();
    if (isGameOver) return;
    if (!isPlaying) return;
    
    if (currentBlock && !currentBlock.isDropping) {
        currentBlock.drop();
    }
}

window.addEventListener('resize', resize);
window.addEventListener('mousedown', handleInput);
window.addEventListener('touchstart', handleInput, {passive: false});

document.getElementById('start-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    startGame();
});

document.getElementById('restart-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    startGame(); 
});

document.getElementById('menu-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    backToMenu(); 
});

document.getElementById('share-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    shareToX();
});

loadHighScore();
resize();