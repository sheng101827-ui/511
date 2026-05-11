import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';

// ==================== 类型定义模块 ====================
export interface DifferencePoint {
  id: number;
  x: number;           // 百分比坐标
  y: number;           // 百分比坐标
  type: 'circle' | 'rect' | 'color' | 'remove' | 'add' | 'size';
  radius?: number;     // 影响范围半径（百分比）
  description: string;
}

export type GameState = 'idle' | 'playing' | 'won';

export interface PointState {
  id: number;
  x: number;
  y: number;
  found: boolean;
}

export interface AnimationState {
  x: number;
  y: number;
  visible: boolean;
}

// ==================== 游戏配置模块 ====================
const GAME_CONFIG = {
  CANVAS_IMAGE_URL: 'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?auto=format&fit=crop&q=80&w=1200&h=900',
  TOTAL_DIFFERENCES: 8,
  MAX_HINTS: 3,
  HIT_RADIUS: 10,      // 点击命中判定半径（百分比）
  HINT_DURATION: 2000,
  WRONG_CLICK_DURATION: 500,
  WIN_DELAY: 600,
};

// 8个真正的差异点配置
const DIFFERENCES: DifferencePoint[] = [
  { id: 1, x: 12, y: 15, type: 'circle', radius: 8, description: '左上角添加白色圆形' },
  { id: 2, x: 35, y: 42, type: 'rect', radius: 10, description: '中间添加蓝色矩形' },
  { id: 3, x: 62, y: 28, type: 'color', radius: 12, description: '颜色变为紫红色' },
  { id: 4, x: 82, y: 55, type: 'add', radius: 8, description: '添加绿色星星标记' },
  { id: 5, x: 28, y: 78, type: 'remove', radius: 10, description: '删除区域元素' },
  { id: 6, x: 50, y: 62, type: 'size', radius: 8, description: '放大的圆形区域' },
  { id: 7, x: 75, y: 18, type: 'circle', radius: 7, description: '右上角黄色标记' },
  { id: 8, x: 18, y: 48, type: 'color', radius: 9, description: '左侧颜色变化区域' },
];

// ==================== 音效模块 ====================
const useSoundManager = () => {
  const audioContextRef = useRef<AudioContext | null>(null);

  const initAudioContext = useCallback(() => {
    if (!audioContextRef.current) {
      audioContextRef.current = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    }
    return audioContextRef.current;
  }, []);

  const playTone = useCallback((frequency: number, duration: number, type: OscillatorType = 'sine', volume: number = 0.3) => {
    try {
      const ctx = initAudioContext();
      if (ctx.state === 'suspended') ctx.resume();
      
      const oscillator = ctx.createOscillator();
      const gainNode = ctx.createGain();
      
      oscillator.connect(gainNode);
      gainNode.connect(ctx.destination);
      
      oscillator.frequency.value = frequency;
      oscillator.type = type;
      
      gainNode.gain.setValueAtTime(volume, ctx.currentTime);
      gainNode.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + duration);
      
      oscillator.start(ctx.currentTime);
      oscillator.stop(ctx.currentTime + duration);
    } catch (e) {
      console.log('音效播放失败:', e);
    }
  }, [initAudioContext]);

  const sounds = useMemo(() => ({
    correct: () => {
      playTone(523.25, 0.12, 'sine', 0.4);
      setTimeout(() => playTone(659.25, 0.15, 'sine', 0.35), 80);
      setTimeout(() => playTone(783.99, 0.2, 'sine', 0.3), 160);
    },
    wrong: () => {
      playTone(200, 0.2, 'square', 0.2);
      setTimeout(() => playTone(150, 0.25, 'square', 0.15), 100);
    },
    hint: () => {
      playTone(440, 0.1, 'triangle', 0.3);
      setTimeout(() => playTone(550, 0.1, 'triangle', 0.3), 100);
      setTimeout(() => playTone(660, 0.15, 'triangle', 0.25), 200);
    },
    win: () => {
      const notes = [523.25, 587.33, 659.25, 698.46, 783.99, 880, 987.77, 1046.5];
      notes.forEach((freq, i) => {
        setTimeout(() => playTone(freq, 0.25, 'sine', 0.35), i * 120);
      });
    },
    start: () => {
      playTone(392, 0.1, 'sine', 0.3);
      setTimeout(() => playTone(523.25, 0.15, 'sine', 0.35), 100);
    },
  }), [playTone]);

  return sounds;
};

// ==================== Canvas渲染模块 ====================
interface GameCanvasProps {
  isModified: boolean;
  gameState: GameState;
  foundPoints: PointState[];
  showHintEffect: AnimationState | null;
  wrongClick: AnimationState | null;
  foundAnimation: AnimationState | null;
  onCanvasClick: (e: React.MouseEvent<HTMLCanvasElement>) => void;
}

const GameCanvas: React.FC<GameCanvasProps> = ({
  isModified,
  gameState,
  foundPoints,
  showHintEffect,
  wrongClick,
  foundAnimation,
  onCanvasClick,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const [imageLoaded, setImageLoaded] = useState(false);

  // 加载基础图片
  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = GAME_CONFIG.CANVAS_IMAGE_URL;
    img.onload = () => {
      imageRef.current = img;
      setImageLoaded(true);
    };
  }, []);

  // Canvas主渲染函数
  const renderCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const img = imageRef.current;

    if (!canvas || !ctx || !img) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const drawWidth = rect.width;
    const drawHeight = rect.height;

    // 1. 绘制基础图片
    ctx.drawImage(img, 0, 0, drawWidth, drawHeight);

    // 2. 如果是修改后的图片，绘制所有视觉差异
    if (isModified && gameState === 'playing') {
      DIFFERENCES.forEach((diff) => {
        const px = (diff.x / 100) * drawWidth;
        const py = (diff.y / 100) * drawHeight;
        const radius = ((diff.radius || 8) / 100) * Math.min(drawWidth, drawHeight);

        ctx.save();
        
        switch (diff.type) {
          case 'circle':
            // 添加彩色圆形
            ctx.beginPath();
            ctx.arc(px, py, radius, 0, Math.PI * 2);
            ctx.fillStyle = diff.id === 7 ? 'rgba(255, 215, 0, 0.85)' : 'rgba(255, 255, 255, 0.9)';
            ctx.fill();
            ctx.strokeStyle = diff.id === 7 ? '#FFD700' : '#FFFFFF';
            ctx.lineWidth = 3;
            ctx.stroke();
            break;

          case 'rect':
            // 添加彩色矩形
            ctx.fillStyle = 'rgba(59, 130, 246, 0.8)';
            ctx.fillRect(px - radius, py - radius * 0.6, radius * 2, radius * 1.2);
            ctx.strokeStyle = '#3B82F6';
            ctx.lineWidth = 3;
            ctx.strokeRect(px - radius, py - radius * 0.6, radius * 2, radius * 1.2);
            break;

          case 'color':
            // 颜色替换效果 - 高饱和度圆形区域
            ctx.beginPath();
            ctx.arc(px, py, radius * 1.2, 0, Math.PI * 2);
            ctx.fillStyle = diff.id === 3 ? 'rgba(219, 39, 119, 0.6)' : 'rgba(168, 85, 247, 0.6)';
            ctx.fill();
            ctx.beginPath();
            ctx.arc(px, py, radius * 0.6, 0, Math.PI * 2);
            ctx.fillStyle = diff.id === 3 ? 'rgba(236, 72, 153, 0.8)' : 'rgba(192, 132, 252, 0.8)';
            ctx.fill();
            break;

          case 'add':
            // 添加星形标记
            ctx.beginPath();
            ctx.arc(px, py, radius, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(34, 197, 94, 0.8)';
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.font = `bold ${radius * 1.2}px Arial`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('★', px, py);
            break;

          case 'remove':
            // 移除效果 - 模糊覆盖
            ctx.beginPath();
            ctx.arc(px, py, radius * 1.3, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(100, 116, 139, 0.7)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(71, 85, 105, 0.8)';
            ctx.lineWidth = 2;
            ctx.setLineDash([5, 5]);
            ctx.stroke();
            ctx.setLineDash([]);
            break;

          case 'size':
            // 放大效果
            ctx.beginPath();
            ctx.arc(px, py, radius * 1.5, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(251, 146, 60, 0.9)';
            ctx.lineWidth = 4;
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(px, py, radius * 0.8, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(251, 146, 60, 0.5)';
            ctx.fill();
            break;
        }
        
        ctx.restore();
      });
    }

    // 3. 绘制已找到的标记
    foundPoints.filter(f => f.found).forEach(point => {
      const px = (point.x / 100) * drawWidth;
      const py = (point.y / 100) * drawHeight;
      const markerSize = Math.min(drawWidth, drawHeight) * 0.07;

      // 外圈
      ctx.beginPath();
      ctx.arc(px, py, markerSize, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(16, 185, 129, 0.35)';
      ctx.fill();
      ctx.strokeStyle = '#10B981';
      ctx.lineWidth = 4;
      ctx.stroke();

      // 对勾
      ctx.strokeStyle = '#059669';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(px - markerSize * 0.45, py);
      ctx.lineTo(px - markerSize * 0.1, py + markerSize * 0.4);
      ctx.lineTo(px + markerSize * 0.45, py - markerSize * 0.35);
      ctx.stroke();
    });

    // 4. 发现动画效果
    if (foundAnimation) {
      const px = (foundAnimation.x / 100) * drawWidth;
      const py = (foundAnimation.y / 100) * drawHeight;
      const animSize = Math.min(drawWidth, drawHeight) * 0.09;

      ctx.beginPath();
      ctx.arc(px, py, animSize, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.8)';
      ctx.lineWidth = 5;
      ctx.stroke();
      
      ctx.beginPath();
      ctx.arc(px, py, animSize * 0.6, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(16, 185, 129, 0.5)';
      ctx.fill();
    }

    // 5. 错误点击反馈
    if (wrongClick) {
      const px = (wrongClick.x / 100) * drawWidth;
      const py = (wrongClick.y / 100) * drawHeight;
      const errorSize = Math.min(drawWidth, drawHeight) * 0.06;

      ctx.beginPath();
      ctx.arc(px, py, errorSize, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(239, 68, 68, 0.35)';
      ctx.fill();
      ctx.strokeStyle = '#EF4444';
      ctx.lineWidth = 3;
      ctx.stroke();

      // X标记
      ctx.strokeStyle = '#DC2626';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px - errorSize * 0.5, py - errorSize * 0.5);
      ctx.lineTo(px + errorSize * 0.5, py + errorSize * 0.5);
      ctx.moveTo(px + errorSize * 0.5, py - errorSize * 0.5);
      ctx.lineTo(px - errorSize * 0.5, py + errorSize * 0.5);
      ctx.stroke();
    }

    // 6. 提示高亮效果
    if (showHintEffect) {
      const px = (showHintEffect.x / 100) * drawWidth;
      const py = (showHintEffect.y / 100) * drawHeight;
      const hintSize = Math.min(drawWidth, drawHeight) * 0.12;

      const gradient = ctx.createRadialGradient(px, py, 0, px, py, hintSize);
      gradient.addColorStop(0, 'rgba(251, 191, 36, 0.7)');
      gradient.addColorStop(0.5, 'rgba(251, 191, 36, 0.3)');
      gradient.addColorStop(1, 'rgba(251, 191, 36, 0)');

      ctx.beginPath();
      ctx.arc(px, py, hintSize, 0, Math.PI * 2);
      ctx.fillStyle = gradient;
      ctx.fill();
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 4;
      ctx.setLineDash([8, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

  }, [isModified, gameState, foundPoints, showHintEffect, wrongClick, foundAnimation, imageLoaded]);

  // 渲染触发
  useEffect(() => {
    renderCanvas();
    const handleResize = () => renderCanvas();
    window.addEventListener('resize', handleResize);
    
    // 定时重绘保证动画流畅
    const animationInterval = setInterval(renderCanvas, 50);
    
    return () => {
      window.removeEventListener('resize', handleResize);
      clearInterval(animationInterval);
    };
  }, [renderCanvas]);

  return (
    <canvas
      ref={canvasRef}
      onClick={onCanvasClick}
      className="w-full h-full object-cover select-none rounded-xl"
      style={{ 
        aspectRatio: '4/3',
        cursor: gameState === 'playing' ? 'crosshair' : 'default',
        touchAction: 'manipulation'
      }}
    />
  );
};

// ==================== 主游戏模块 ====================
const App: React.FC = () => {
  // 音效管理器
  const sounds = useSoundManager();

  // 游戏状态
  const [gameState, setGameState] = useState<GameState>('idle');
  const [foundPoints, setFoundPoints] = useState<PointState[]>([]);
  const [time, setTime] = useState(0);
  const [remainingHints, setRemainingHints] = useState(GAME_CONFIG.MAX_HINTS);
  const [showHintEffect, setShowHintEffect] = useState<AnimationState | null>(null);
  const [wrongClick, setWrongClick] = useState<AnimationState | null>(null);
  const [foundAnimation, setFoundAnimation] = useState<AnimationState | null>(null);

  const timerRef = useRef<number | null>(null);

  // 初始化游戏
  const initGame = useCallback(() => {
    setFoundPoints(DIFFERENCES.map(d => ({ ...d, found: false })));
    setTime(0);
    setRemainingHints(GAME_CONFIG.MAX_HINTS);
    setShowHintEffect(null);
    setWrongClick(null);
    setFoundAnimation(null);
  }, []);

  // 开始游戏
  const startGame = useCallback(() => {
    initGame();
    setGameState('playing');
    sounds.start();
  }, [initGame, sounds]);

  // 计时器Effect
  useEffect(() => {
    if (gameState === 'playing') {
      timerRef.current = window.setInterval(() => {
        setTime(prev => prev + 1);
      }, 1000);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
    }

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, [gameState]);

  // 计算两点距离
  const getDistance = (x1: number, y1: number, x2: number, y2: number): number => {
    return Math.sqrt(Math.pow(x1 - x2, 2) + Math.pow(y1 - y2, 2));
  };

  // 处理Canvas点击事件
  const handleCanvasClick = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (gameState !== 'playing') return;

    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;

    let found = false;
    let foundPoint: DifferencePoint | null = null;

    // 检查是否命中差异点
    for (const point of DIFFERENCES) {
      const distance = getDistance(x, y, point.x, point.y);
      const isAlreadyFound = foundPoints.find(f => f.id === point.id)?.found;
      
      if (distance < GAME_CONFIG.HIT_RADIUS && !isAlreadyFound) {
        found = true;
        foundPoint = point;
        break;
      }
    }

    if (found && foundPoint) {
      // 正确命中
      const newFound = foundPoints.map(f => 
        f.id === foundPoint!.id ? { ...f, found: true } : f
      );
      setFoundPoints(newFound);
      setFoundAnimation({ x: foundPoint.x, y: foundPoint.y, visible: true });
      sounds.correct();

      setTimeout(() => {
        setFoundAnimation(null);
      }, 600);

      // 检查胜利条件
      if (newFound.every(f => f.found)) {
        if (timerRef.current) clearInterval(timerRef.current);
        setTimeout(() => {
          setGameState('won');
          sounds.win();
        }, GAME_CONFIG.WIN_DELAY);
      }
    } else {
      // 错误点击
      setWrongClick({ x, y, visible: true });
      sounds.wrong();
      setTimeout(() => setWrongClick(null), GAME_CONFIG.WRONG_CLICK_DURATION);
    }
  }, [gameState, foundPoints, sounds]);

  // 提示功能
  const showHint = useCallback(() => {
    if (remainingHints <= 0 || gameState !== 'playing') return;

    const unfoundPoint = foundPoints.find(f => !f.found);
    if (unfoundPoint) {
      setShowHintEffect({ x: unfoundPoint.x, y: unfoundPoint.y, visible: true });
      setRemainingHints(prev => prev - 1);
      sounds.hint();
      setTimeout(() => setShowHintEffect(null), GAME_CONFIG.HINT_DURATION);
    }
  }, [remainingHints, gameState, foundPoints, sounds]);

  // 格式化时间
  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const foundCount = foundPoints.filter(f => f.found).length;
  const totalCount = DIFFERENCES.length;

  // ==================== UI渲染 ====================
  return (
    <div className="min-h-screen bg-gradient-to-br from-teal-600 via-emerald-700 to-green-800 p-4 md:p-6">
      <div className="max-w-6xl mx-auto">
        {/* 头部 */}
        <header className="text-center mb-6">
          <h1 className="text-4xl md:text-5xl font-extrabold text-white mb-2 drop-shadow-lg tracking-wide">
            🔍 趣味找茬
          </h1>
          <p className="text-teal-100 text-lg">找出两张图片之间的所有 {totalCount} 个不同点！</p>
        </header>

        {/* 状态栏 */}
        <div className="bg-white/95 backdrop-blur-md rounded-2xl p-4 mb-6 shadow-xl">
          <div className="flex flex-wrap justify-between items-center gap-4">
            {/* 找到数量 */}
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-gradient-to-br from-emerald-400 to-emerald-600 rounded-xl flex items-center justify-center shadow-lg">
                <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <div>
                <div className="text-xs text-gray-500 uppercase tracking-wider font-medium">已找到</div>
                <div className="text-2xl font-bold text-gray-800">
                  <span className="text-emerald-600">{foundCount}</span>
                  <span className="text-gray-400 mx-1">/</span>
                  <span className="text-gray-600">{totalCount}</span>
                </div>
              </div>
            </div>

            {/* 进度条 */}
            <div className="hidden md:flex flex-1 max-w-xs mx-4">
              <div className="w-full bg-gray-200 rounded-full h-3 overflow-hidden">
                <div 
                  className="h-full bg-gradient-to-r from-emerald-400 to-emerald-600 transition-all duration-500 ease-out rounded-full"
                  style={{ width: `${(foundCount / totalCount) * 100}%` }}
                />
              </div>
            </div>

            {/* 计时器 */}
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-gradient-to-br from-amber-400 to-amber-600 rounded-xl flex items-center justify-center shadow-lg">
                <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <div>
                <div className="text-xs text-gray-500 uppercase tracking-wider font-medium">用时</div>
                <div className="text-2xl font-bold text-gray-800 font-mono">{formatTime(time)}</div>
              </div>
            </div>

            {/* 提示剩余 */}
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-gradient-to-br from-sky-400 to-sky-600 rounded-xl flex items-center justify-center shadow-lg">
                <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                </svg>
              </div>
              <div>
                <div className="text-xs text-gray-500 uppercase tracking-wider font-medium">提示剩余</div>
                <div className="text-2xl font-bold text-sky-600">{remainingHints}</div>
              </div>
            </div>
          </div>
        </div>

        {/* 游戏区域 */}
        <div className="bg-white/95 backdrop-blur-md rounded-2xl p-4 md:p-6 shadow-xl mb-6">
          {/* 开始按钮覆盖层 */}
          {gameState === 'idle' && (
            <div className="mb-6 p-8 bg-gradient-to-r from-teal-500 to-emerald-500 rounded-xl text-center shadow-lg">
              <h2 className="text-2xl font-bold text-white mb-2">准备好了吗？</h2>
              <p className="text-teal-100 mb-4">点击开始按钮，找出图片中的所有 {totalCount} 处差异</p>
              <button
                onClick={startGame}
                className="px-8 py-4 bg-white text-emerald-600 font-bold text-xl rounded-full shadow-lg hover:shadow-xl transition-all duration-300 hover:scale-105 active:scale-95"
              >
                🎮 开始游戏
              </button>
            </div>
          )}

          {/* Canvas图片比对区域 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
            <div>
              <div className="text-center mb-2">
                <span className="inline-block px-4 py-1 bg-slate-200 text-slate-700 rounded-full text-sm font-semibold">
                  📷 原始图片
                </span>
              </div>
              <div className="rounded-xl shadow-2xl overflow-hidden">
                <GameCanvas
                  isModified={false}
                  gameState={gameState}
                  foundPoints={foundPoints}
                  showHintEffect={showHintEffect}
                  wrongClick={wrongClick}
                  foundAnimation={foundAnimation}
                  onCanvasClick={handleCanvasClick}
                />
              </div>
            </div>
            
            <div>
              <div className="text-center mb-2">
                <span className="inline-block px-4 py-1 bg-slate-700 text-white rounded-full text-sm font-semibold">
                  🔍 对比图片 (共 {totalCount} 处差异)
                </span>
              </div>
              <div className="rounded-xl shadow-2xl overflow-hidden">
                <GameCanvas
                  isModified={true}
                  gameState={gameState}
                  foundPoints={foundPoints}
                  showHintEffect={showHintEffect}
                  wrongClick={wrongClick}
                  foundAnimation={foundAnimation}
                  onCanvasClick={handleCanvasClick}
                />
              </div>
            </div>
          </div>
        </div>

        {/* 控制面板 */}
        <div className="flex flex-wrap justify-center gap-4">
          {gameState === 'playing' && (
            <>
              <button
                onClick={showHint}
                disabled={remainingHints <= 0}
                className={`px-6 py-3 rounded-xl font-bold transition-all duration-300 flex items-center gap-2 ${
                  remainingHints > 0
                    ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-white hover:shadow-lg hover:scale-105 active:scale-95'
                    : 'bg-gray-300 text-gray-500 cursor-not-allowed'
                }`}
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                </svg>
                提示 ({remainingHints})
              </button>
              
              <button
                onClick={startGame}
                className="px-6 py-3 bg-gradient-to-r from-slate-600 to-slate-700 text-white rounded-xl font-bold transition-all duration-300 flex items-center gap-2 hover:shadow-lg hover:scale-105 active:scale-95"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                重新开始
              </button>
            </>
          )}

          {gameState === 'idle' && (
            <button
              onClick={startGame}
              className="px-8 py-4 bg-gradient-to-r from-emerald-500 to-green-600 text-white rounded-2xl font-bold text-lg transition-all duration-300 flex items-center gap-2 hover:shadow-xl hover:scale-105 active:scale-95"
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              开始游戏
            </button>
          )}
        </div>

        {/* 游戏说明 */}
        <div className="mt-6 text-center">
          <div className="inline-flex items-center gap-2 px-4 py-2 bg-white/20 backdrop-blur-sm rounded-full text-teal-100 text-sm">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span>💡 提示：对比两张图片，点击差异位置即可标记。仔细观察颜色、形状、标记的变化！</span>
          </div>
        </div>
      </div>

      {/* 胜利弹窗 */}
      {gameState === 'won' && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-3xl p-8 max-w-md w-full text-center relative overflow-hidden shadow-2xl">
            <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-r from-emerald-500 via-teal-500 to-green-500" />

            <div className="relative z-10">
              <div className="w-32 h-32 mx-auto mb-6 bg-gradient-to-br from-amber-400 to-orange-500 rounded-full flex items-center justify-center shadow-2xl">
                <span className="text-6xl">🎉</span>
              </div>

              <h2 className="text-3xl font-extrabold text-gray-800 mb-2">恭喜通关！</h2>
              <p className="text-gray-500 mb-6">您成功找到了所有 {totalCount} 个不同点！</p>

              <div className="bg-gradient-to-br from-teal-50 to-emerald-50 rounded-2xl p-6 mb-6">
                <div className="grid grid-cols-2 gap-4">
                  <div className="text-center">
                    <div className="w-12 h-12 mx-auto bg-emerald-500 rounded-xl flex items-center justify-center mb-2">
                      <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                    </div>
                    <div className="text-sm text-gray-500">找到数量</div>
                    <div className="text-2xl font-bold text-emerald-600">{totalCount} ✓</div>
                  </div>
                  <div className="text-center">
                    <div className="w-12 h-12 mx-auto bg-amber-500 rounded-xl flex items-center justify-center mb-2">
                      <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                    </div>
                    <div className="text-sm text-gray-500">用时</div>
                    <div className="text-2xl font-bold text-amber-600">{formatTime(time)}</div>
                  </div>
                </div>
              </div>

              <div className="mb-6 p-4 bg-amber-50 rounded-xl flex items-center justify-center gap-2">
                <svg className="w-6 h-6 text-amber-500 flex-shrink-0" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z" />
                </svg>
                <span className="text-amber-800 font-bold">🏆 太厉害了！您真是找茬高手！</span>
              </div>

              <button
                onClick={startGame}
                className="w-full py-4 bg-gradient-to-r from-emerald-500 to-green-600 text-white rounded-xl font-bold text-lg transition-all duration-300 flex items-center justify-center gap-2 hover:shadow-lg hover:scale-105 active:scale-95"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                再玩一次
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 自定义动画样式 */}
      <style>{`
        @keyframes bounce-in {
          0% { transform: scale(0.5); opacity: 0; }
          50% { transform: scale(1.05); opacity: 1; }
          100% { transform: scale(1); }
        }
        .animate-bounce-in {
          animation: bounce-in 0.5s ease-out;
        }
        @keyframes pulse-ring {
          0% { transform: scale(0.6); opacity: 1; }
          100% { transform: scale(1.4); opacity: 0; }
        }
      `}</style>
    </div>
  );
};

export default App;
