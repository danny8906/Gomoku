// Cloudflare Workers AI 五子棋遊戲
// 遊戲邏輯和 AI 實作

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    
    // 路由處理
    if (url.pathname === '/') {
      return new Response(getGameHTML(), {
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
      });
    }


    if (url.pathname === '/api/move' && request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch (error) {
        return jsonResponse({ error: '無效的 JSON 格式' }, 400);
      }

      const validationError = validateMoveRequest(body);
      if (validationError) {
        return jsonResponse({ error: validationError }, 400);
      }

      try {
        const result = await handlePlayerMove(body.board, body.playerMove, env);
        return jsonResponse(result);
      } catch (error) {
        console.error('處理 /api/move 失敗:', error);
        return jsonResponse({ error: '伺服器內部錯誤，請重試' }, 500);
      }
    }

    return new Response('404 Not Found', { status: 404 });
  },

  // 背景自動訓練 Cron 事件處理器
  async scheduled(controller, env, ctx) {
    const cron = controller.cron;
    console.log(`🤖 背景訓練開始: ${cron}`);
    
    try {
      if (cron === '0 */6 * * *') {
        // 每 6 小時執行輕量訓練
        await performLightTraining(env);
      } else if (cron === '0 3 * * *') {
        // 每天 03:00 (UTC) 執行深度訓練
        await performDeepTraining(env);
      }
      
      console.log('✅ 背景訓練完成');
    } catch (error) {
      console.error('❌ 背景訓練失敗:', error);
    }
  }
};

// 遊戲邏輯類別
class GomokuGame {
  constructor() {
    this.BOARD_SIZE = 15;
    this.EMPTY = 0;
    this.PLAYER = 1;
    this.AI = 2;
  }

  // 檢查是否獲勝
  checkWin(board, row, col, player) {
    const directions = [
      [0, 1],   // 水平
      [1, 0],   // 垂直
      [1, 1],   // 對角線 \
      [1, -1]   // 對角線 /
    ];

    for (const [dx, dy] of directions) {
      let count = 1;
      
      // 檢查正方向
      let r = row + dx, c = col + dy;
      while (r >= 0 && r < this.BOARD_SIZE && c >= 0 && c < this.BOARD_SIZE && 
             board[r][c] === player) {
        count++;
        r += dx;
        c += dy;
      }
      
      // 檢查反方向
      r = row - dx;
      c = col - dy;
      while (r >= 0 && r < this.BOARD_SIZE && c >= 0 && c < this.BOARD_SIZE && 
             board[r][c] === player) {
        count++;
        r -= dx;
        c -= dy;
      }
      
      if (count >= 5) return true;
    }
    
    return false;
  }

  // 評估位置分數
  evaluatePosition(board, row, col, player) {
    const directions = [[0, 1], [1, 0], [1, 1], [1, -1]];
    let totalScore = 0;

    for (const [dx, dy] of directions) {
      let score = this.evaluateDirection(board, row, col, dx, dy, player);
      totalScore += score;
    }

    // 中心位置加分
    const center = Math.floor(this.BOARD_SIZE / 2);
    const distanceFromCenter = Math.abs(row - center) + Math.abs(col - center);
    totalScore += Math.max(0, 10 - distanceFromCenter);

    return totalScore;
  }

  evaluateDirection(board, row, col, dx, dy, player) {
    let count = 1;
    let blocked = 0;
    
    // 檢查正方向
    let r = row + dx, c = col + dy;
    while (r >= 0 && r < this.BOARD_SIZE && c >= 0 && c < this.BOARD_SIZE) {
      if (board[r][c] === player) {
        count++;
      } else if (board[r][c] === this.EMPTY) {
        break;
      } else {
        blocked++;
        break;
      }
      r += dx;
      c += dy;
    }
    if (r < 0 || r >= this.BOARD_SIZE || c < 0 || c >= this.BOARD_SIZE) blocked++;
    
    // 檢查反方向
    r = row - dx;
    c = col - dy;
    while (r >= 0 && r < this.BOARD_SIZE && c >= 0 && c < this.BOARD_SIZE) {
      if (board[r][c] === player) {
        count++;
      } else if (board[r][c] === this.EMPTY) {
        break;
      } else {
        blocked++;
        break;
      }
      r -= dx;
      c -= dy;
    }
    if (r < 0 || r >= this.BOARD_SIZE || c < 0 || c >= this.BOARD_SIZE) blocked++;

    // 根據連子數和阻擋情況計分
    if (count >= 5) return 100000;
    if (count === 4 && blocked === 0) return 10000;
    if (count === 4 && blocked === 1) return 1000;
    if (count === 3 && blocked === 0) return 1000;
    if (count === 3 && blocked === 1) return 100;
    if (count === 2 && blocked === 0) return 100;
    if (count === 2 && blocked === 1) return 10;
    
    return 1;
  }

  // AI 移動邏輯
  getAIMove(board) {
    const moves = this.getPossibleMoves(board);

    // 1. 最高優先級：檢查 AI 是否能獲勝
    for (const [row, col] of moves) {
      board[row][col] = this.AI;
      if (this.checkWin(board, row, col, this.AI)) {
        board[row][col] = this.EMPTY;
        console.log(`🏆 AI 發現獲勝位置: (${row},${col})`);
        return { row, col, winning: true, priority: 'win' };
      }
      board[row][col] = this.EMPTY;
    }
    
    // 2. 第二優先級：檢查是否需要阻擋玩家獲勝
    for (const [row, col] of moves) {
      board[row][col] = this.PLAYER;
      if (this.checkWin(board, row, col, this.PLAYER)) {
        board[row][col] = this.EMPTY;
        console.log(`🛡️ AI 阻擋玩家獲勝: (${row},${col})`);
        return { row, col, blocking: true, priority: 'block' };
      }
      board[row][col] = this.EMPTY;
    }

    // 3. 第三優先級：檢查 AI 四連威脅
    for (const [row, col] of moves) {
      board[row][col] = this.AI;
      const aiConnections = this.countConnections(board, row, col, this.AI);
      if (aiConnections >= 4) {
        board[row][col] = this.EMPTY;
        console.log(`⚡ AI 形成四連威脅: (${row},${col})`);
        return { row, col, threat: true, priority: 'ai_threat' };
      }
      board[row][col] = this.EMPTY;
    }

    // 4. 第四優先級：阻擋玩家四連威脅
    for (const [row, col] of moves) {
      board[row][col] = this.PLAYER;
      const playerConnections = this.countConnections(board, row, col, this.PLAYER);
      if (playerConnections >= 4) {
        board[row][col] = this.EMPTY;
        console.log(`🚫 AI 阻擋玩家四連: (${row},${col})`);
        return { row, col, blockThreat: true, priority: 'block_threat' };
      }
      board[row][col] = this.EMPTY;
    }

    // 5. 新增：檢查是否需要阻擋玩家危險的三連
    for (const [row, col] of moves) {
      board[row][col] = this.PLAYER;
      if (checkOpenThreeThreat(board, row, col, this.PLAYER)) {
        board[row][col] = this.EMPTY;
        console.log(`🚨 AI 阻擋玩家危險三連: (${row},${col})`);
        return { row, col, blockThreeThreat: true, priority: 'block_three' };
      }
      board[row][col] = this.EMPTY;
    }

    // 6. 檢查 AI 是否能形成危險的三連
    for (const [row, col] of moves) {
      board[row][col] = this.AI;
      if (checkOpenThreeThreat(board, row, col, this.AI)) {
        board[row][col] = this.EMPTY;
        console.log(`⚡ AI 形成危險三連: (${row},${col})`);
        return { row, col, aiThreeThreat: true, priority: 'ai_three' };
      }
      board[row][col] = this.EMPTY;
    }

    // 7. 評估所有其他位置
    let bestScore = -Infinity;
    let bestMove = null;

    for (const [row, col] of moves) {
      // 評估 AI 位置
      board[row][col] = this.AI;
      let score = this.evaluatePosition(board, row, col, this.AI);
      
      // 評估阻擋對手的價值
      board[row][col] = this.PLAYER;
      const blockScore = this.evaluatePosition(board, row, col, this.PLAYER);
      score += blockScore * 0.9; // 提高阻擋權重
      
      board[row][col] = this.EMPTY;
      
      if (score > bestScore) {
        bestScore = score;
        bestMove = { row, col, score: score };
      }
    }

    if (bestMove) {
      console.log(`🤖 AI 選擇位置: (${bestMove.row},${bestMove.col}), 分數: ${bestMove.score}`);
    }

    return bestMove;
  }

  // 計算連線數的輔助函數
  countConnections(board, row, col, player) {
    const directions = [[0, 1], [1, 0], [1, 1], [1, -1]];
    let maxConnections = 1;
    
    for (const [dx, dy] of directions) {
      let count = 1;
      
      // 正方向
      let r = row + dx, c = col + dy;
      while (r >= 0 && r < this.BOARD_SIZE && c >= 0 && c < this.BOARD_SIZE && 
             board[r][c] === player) {
        count++;
        r += dx;
        c += dy;
      }
      
      // 反方向
      r = row - dx;
      c = col - dy;
      while (r >= 0 && r < this.BOARD_SIZE && c >= 0 && c < this.BOARD_SIZE && 
             board[r][c] === player) {
        count++;
        r -= dx;
        c -= dy;
      }
      
      maxConnections = Math.max(maxConnections, count);
    }
    
    return maxConnections;
  }

  // 獲取可能的移動位置（在已有棋子附近）
  getPossibleMoves(board) {
    const moves = [];
    const visited = new Set();

    for (let i = 0; i < this.BOARD_SIZE; i++) {
      for (let j = 0; j < this.BOARD_SIZE; j++) {
        if (board[i][j] !== this.EMPTY) {
          // 檢查周圍的空位
          for (let di = -2; di <= 2; di++) {
            for (let dj = -2; dj <= 2; dj++) {
              const ni = i + di;
              const nj = j + dj;
              const key = `${ni},${nj}`;
              
              if (ni >= 0 && ni < this.BOARD_SIZE && 
                  nj >= 0 && nj < this.BOARD_SIZE && 
                  board[ni][nj] === this.EMPTY && 
                  !visited.has(key)) {
                moves.push([ni, nj]);
                visited.add(key);
              }
            }
          }
        }
      }
    }

    // 如果是第一步，返回中心附近的位置
    if (moves.length === 0) {
      const center = Math.floor(this.BOARD_SIZE / 2);
      for (let i = center - 2; i <= center + 2; i++) {
        for (let j = center - 2; j <= center + 2; j++) {
          if (i >= 0 && i < this.BOARD_SIZE && j >= 0 && j < this.BOARD_SIZE) {
            moves.push([i, j]);
          }
        }
      }
    }

    return moves;
  }
}

// JSON 回應輔助函數
function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

// 驗證 /api/move 請求內容，回傳錯誤訊息或 null
function validateMoveRequest(body) {
  if (!body || typeof body !== 'object') return '無效的請求格式';

  const { board, playerMove } = body;

  // 棋盤必須是 15x15，值只能是 0/1/2
  if (!Array.isArray(board) || board.length !== 15) return '無效的棋盤';
  for (const row of board) {
    if (!Array.isArray(row) || row.length !== 15) return '無效的棋盤';
    for (const cell of row) {
      if (cell !== 0 && cell !== 1 && cell !== 2) return '無效的棋盤';
    }
  }

  // 落點必須是合法整數座標
  if (!playerMove ||
      !Number.isInteger(playerMove.row) || !Number.isInteger(playerMove.col) ||
      playerMove.row < 0 || playerMove.row >= 15 ||
      playerMove.col < 0 || playerMove.col >= 15) {
    return '無效的移動';
  }

  // 黑子（玩家）先手且伺服器每回合補上白子，玩家落子前雙方子數應相等
  let playerCount = 0;
  let aiCount = 0;
  for (const row of board) {
    for (const cell of row) {
      if (cell === 1) playerCount++;
      else if (cell === 2) aiCount++;
    }
  }
  if (playerCount !== aiCount) return '棋盤狀態不一致';

  // 已分出勝負的棋局不應再送出移動
  const connections = analyzeConnections(board);
  if (connections.player >= 5 || connections.ai >= 5) return '棋局已結束';

  return null;
}

// 處理玩家移動 - 使用 Cloudflare AI
async function handlePlayerMove(board, playerMove, env) {
  const game = new GomokuGame();
  const { row, col } = playerMove;

  // 驗證移動
  if (row < 0 || row >= 15 || col < 0 || col >= 15 || board[row][col] !== 0) {
    return { error: '無效的移動' };
  }

  // 執行玩家移動
  board[row][col] = game.PLAYER;

  // 檢查玩家是否獲勝
  if (game.checkWin(board, row, col, game.PLAYER)) {
    // 儲存棋譜到 Vectorize
    await saveGameToVectorize(board, 'player', env);
    
    return { 
      board, 
      gameOver: true, 
      winner: 'player',
      message: '恭喜你獲勝了！' 
    };
  }

  // 使用 Cloudflare AI 決定下一步
  let aiMove;
  try {
    aiMove = await getAIMoveWithCloudflareAI(board, env);
  } catch (error) {
    console.error('Cloudflare AI 錯誤，回退到傳統 AI:', error);
    // 如果 AI 服務失敗，回退到傳統演算法
    aiMove = game.getAIMove(board);
  }

  if (!aiMove) {
    return { 
      board, 
      gameOver: true, 
      winner: 'draw',
      message: '遊戲平局！' 
    };
  }

  board[aiMove.row][aiMove.col] = game.AI;

  // 檢查 AI 是否獲勝
  if (game.checkWin(board, aiMove.row, aiMove.col, game.AI)) {
    // 儲存棋譜到 Vectorize
    await saveGameToVectorize(board, 'ai', env);
    
    return { 
      board, 
      aiMove,
      gameOver: true, 
      winner: 'ai',
      message: 'AI 獲勝了！再試一次吧！' 
    };
  }

  return { board, aiMove };
}

// 使用 Cloudflare AI + RAG 獲取最佳移動
async function getAIMoveWithCloudflareAI(board, env) {
  const game = new GomokuGame();
  
  // 首先進行關鍵決策檢查（獲勝和阻擋）
  const criticalMove = checkCriticalMoves(board, game);
  if (criticalMove) {
    console.log(`🎯 關鍵移動: ${criticalMove.type}`);
    return criticalMove;
  }
  
  try {
    // 1. 生成當前棋盤狀態的向量
    const boardVector = await generateBoardEmbedding(board, env);
    
    // 2. 從 Vectorize 檢索相似的棋局
    const similarGames = await retrieveSimilarGames(boardVector, env);
    
    // 3. 分析當前棋盤的威脅狀況
    const threatAnalysis = analyzeBoardThreats(board);
    
    // 4. 構建增強的提示
    const boardDescription = describeBoardState(board);
    const gameKnowledge = formatSimilarGames(similarGames);
    
    const prompt = `你是五子棋大師。分析棋盤並選擇最佳移動：

當前棋盤 (0=空格，1=黑子玩家，2=白子AI)：
${boardDescription}

威脅分析：
- 玩家威脅: ${threatAnalysis.playerThreats} 個
- AI 威脅: ${threatAnalysis.aiThreats} 個
- 玩家最長連線: ${threatAnalysis.playerMaxConnection}
- AI 最長連線: ${threatAnalysis.aiMaxConnection}

歷史棋局參考：
${gameKnowledge}

決策優先級：
1. 🏆 如果能五連獲勝，立即下獲勝位置
2. 🛡️ 如果玩家即將五連，必須阻擋
3. 🎯 如果能形成四連威脅，優先考慮
4. ⚡ 阻擋玩家的四連威脅
5. 🚨 阻擋玩家危險的開放三連（兩端開放或能延伸成四連）
6. ⚡ 形成自己的危險三連威脅
7. 📊 參考相似棋局的成功策略
8. 🎪 形成多重威脅位置

只回答座標，格式：行,列 (例如：7,8)`;

    const response = await env.AI.run('@cf/meta/llama-3.1-8b-instruct-fast', {
      messages: [
        { role: 'system', content: '你是五子棋大師。優先考慮獲勝和阻擋，然後參考歷史經驗。只回答座標。' },
        { role: 'user', content: prompt }
      ],
      max_tokens: 256,
      temperature: 0.1
    });

    // 解析 AI 回應
    const rawResponse = response?.response ?? response?.choices?.[0]?.message?.content ?? '';
    const aiResponse = String(rawResponse).trim();
    console.log('LLM 原始回應:', aiResponse.slice(0, 200) || '(空字串)');
    if (!aiResponse) {
      console.log('LLM 回應欄位:', JSON.stringify(Object.keys(response || {})));
    }
    const coords = parseAIResponse(aiResponse, board);
    
    if (coords && board[coords.row][coords.col] === 0) {
      return { row: coords.row, col: coords.col, aiPowered: true, ragEnhanced: true };
    }
  } catch (error) {
    console.error('RAG 增強 AI 調用失敗:', error);
  }

  // 如果 AI 回應無效，使用傳統演算法
  console.log('🔄 回退到傳統 AI 演算法');
  return game.getAIMove(board);
}

// 基本 AI 移動（無 RAG）
async function getBasicAIMove(board, env) {
  const game = new GomokuGame();
  
  // 首先檢查關鍵移動
  const criticalMove = checkCriticalMoves(board, game);
  if (criticalMove) {
    console.log(`🎯 基本AI關鍵移動: ${criticalMove.type}`);
    return criticalMove;
  }
  
  const boardDescription = describeBoardState(board);
  const threatAnalysis = analyzeBoardThreats(board);
  
  const prompt = `五子棋規則：連續5個同色棋子獲勝。你是AI白子(2)，對手是黑子(1)。

棋盤狀態 (0=空格，1=黑子，2=白子)：
${boardDescription}

威脅分析：
- 黑子威脅: ${threatAnalysis.playerThreats}
- 白子威脅: ${threatAnalysis.aiThreats}
- 黑子最長: ${threatAnalysis.playerMaxConnection}
- 白子最長: ${threatAnalysis.aiMaxConnection}

決策原則：
1. 🏆 能連5子立即獲勝 → 下獲勝位置
2. 🛡️ 黑子即將連5 → 必須阻擋
3. 🎯 能連4子形成威脅 → 優先考慮
4. ⚡ 阻擋黑子連4 → 防守
5. 🚨 阻擋黑子危險三連 → 預防性防守
6. ⚡ 形成自己的危險三連 → 攻擊威脅
7. 📈 連3子擴展 → 攻擊
8. 🎪 中心位置 → 控制

只回答座標：行,列`;

  try {
    const response = await env.AI.run('@cf/meta/llama-3.1-8b-instruct-fast', {
      messages: [
        { role: 'system', content: '你是五子棋AI。優先獲勝和阻擋。連續5個棋子獲勝。只回答座標。' },
        { role: 'user', content: prompt }
      ],
      max_tokens: 256,
      temperature: 0.05
    });

    const rawResponse = response?.response ?? response?.choices?.[0]?.message?.content ?? '';
    const aiResponse = String(rawResponse).trim();
    console.log('LLM 原始回應:', aiResponse.slice(0, 200) || '(空字串)');
    if (!aiResponse) {
      console.log('LLM 回應欄位:', JSON.stringify(Object.keys(response || {})));
    }
    const coords = parseAIResponse(aiResponse, board);
    
    if (coords && board[coords.row][coords.col] === 0) {
      return { row: coords.row, col: coords.col, aiPowered: true };
    }
  } catch (error) {
    console.error('基本 AI 調用失敗:', error);
  }

  // 最後回退到傳統演算法
  console.log('🔄 使用傳統演算法');
  return game.getAIMove(board);
}

// 描述棋盤狀態
function describeBoardState(board) {
  let description = '';
  for (let i = 0; i < 15; i++) {
    const row = board[i].join(',');
    description += `第${i}行: ${row}\n`;
  }
  return description;
}

// 解析 AI 回應座標
function parseAIResponse(response, board) {
  try {
    // 尋找座標格式 (數字,數字)
    const coordMatch = response.match(/(\d+)[,\s]+(\d+)/);
    if (coordMatch) {
      const row = parseInt(coordMatch[1]);
      const col = parseInt(coordMatch[2]);
      
      // 驗證座標有效性
      if (row >= 0 && row < 15 && col >= 0 && col < 15 && board[row][col] === 0) {
        return { row, col };
      }
    }
    
    // 如果無法解析，返回 null
    return null;
  } catch (error) {
    console.error('解析 AI 回應錯誤:', error);
    return null;
  }
}

// 檢查開放三連威脅
function checkOpenThreeThreat(board, row, col, player) {
  const directions = [[0, 1], [1, 0], [1, 1], [1, -1]];
  
  for (const [dx, dy] of directions) {
    let count = 1;
    let openEnds = 0;
    
    // 檢查正方向
    let r = row + dx, c = col + dy;
    let positiveCount = 0;
    while (r >= 0 && r < 15 && c >= 0 && c < 15 && board[r][c] === player) {
      positiveCount++;
      r += dx;
      c += dy;
    }
    // 檢查正方向是否開放
    if (r >= 0 && r < 15 && c >= 0 && c < 15 && board[r][c] === 0) {
      openEnds++;
    }
    
    // 檢查反方向
    r = row - dx;
    c = col - dy;
    let negativeCount = 0;
    while (r >= 0 && r < 15 && c >= 0 && c < 15 && board[r][c] === player) {
      negativeCount++;
      r -= dx;
      c -= dy;
    }
    // 檢查反方向是否開放
    if (r >= 0 && r < 15 && c >= 0 && c < 15 && board[r][c] === 0) {
      openEnds++;
    }
    
    count = 1 + positiveCount + negativeCount;
    
    // 如果是三連且兩端都開放，或者是三連且至少一端開放且能延伸到四連
    if (count === 3 && openEnds >= 1) {
      // 進一步檢查是否能形成危險的四連威脅
      if (openEnds === 2 || canFormFourThreat(board, row, col, dx, dy, player, positiveCount, negativeCount)) {
        return true;
      }
    }
  }
  
  return false;
}

// 檢查是否能形成四連威脅
function canFormFourThreat(board, row, col, dx, dy, player, positiveCount, negativeCount) {
  // 檢查在開放端放置棋子後是否能形成四連
  const checkPositions = [];
  
  // 檢查正方向的延伸位置
  let r = row + dx * (positiveCount + 1);
  let c = col + dy * (positiveCount + 1);
  if (r >= 0 && r < 15 && c >= 0 && c < 15 && board[r][c] === 0) {
    checkPositions.push([r, c]);
  }
  
  // 檢查反方向的延伸位置
  r = row - dx * (negativeCount + 1);
  c = col - dy * (negativeCount + 1);
  if (r >= 0 && r < 15 && c >= 0 && c < 15 && board[r][c] === 0) {
    checkPositions.push([r, c]);
  }
  
  // 模擬在這些位置放棋，看是否能形成四連
  for (const [testR, testC] of checkPositions) {
    board[testR][testC] = player;
    const connections = countMaxConnection(board, testR, testC, player);
    board[testR][testC] = 0; // 還原
    
    if (connections >= 4) {
      return true;
    }
  }
  
  return false;
}

// 檢查關鍵移動（獲勝和阻擋）
function checkCriticalMoves(board, game) {
  const moves = game.getPossibleMoves(board);
  
  // 1. 檢查 AI 是否能獲勝
  for (const [row, col] of moves) {
    board[row][col] = game.AI;
    if (game.checkWin(board, row, col, game.AI)) {
      board[row][col] = game.EMPTY;
      return { row, col, type: 'AI獲勝', priority: 1000 };
    }
    board[row][col] = game.EMPTY;
  }
  
  // 2. 檢查是否需要阻擋玩家獲勝
  for (const [row, col] of moves) {
    board[row][col] = game.PLAYER;
    if (game.checkWin(board, row, col, game.PLAYER)) {
      board[row][col] = game.EMPTY;
      return { row, col, type: '阻擋玩家', priority: 999 };
    }
    board[row][col] = game.EMPTY;
  }
  
  // 3. 檢查 AI 是否能形成四連威脅
  for (const [row, col] of moves) {
    board[row][col] = game.AI;
    const connections = countMaxConnection(board, row, col, game.AI);
    if (connections >= 4) {
      board[row][col] = game.EMPTY;
      return { row, col, type: 'AI四連威脅', priority: 800 };
    }
    board[row][col] = game.EMPTY;
  }
  
  // 4. 檢查是否需要阻擋玩家四連
  for (const [row, col] of moves) {
    board[row][col] = game.PLAYER;
    const connections = countMaxConnection(board, row, col, game.PLAYER);
    if (connections >= 4) {
      board[row][col] = game.EMPTY;
      return { row, col, type: '阻擋玩家四連', priority: 700 };
    }
    board[row][col] = game.EMPTY;
  }
  
  // 5. 新增：檢查是否需要阻擋玩家危險的三連
  for (const [row, col] of moves) {
    board[row][col] = game.PLAYER;
    if (checkOpenThreeThreat(board, row, col, game.PLAYER)) {
      board[row][col] = game.EMPTY;
      console.log(`🚨 AI 阻擋玩家危險三連: (${row},${col})`);
      return { row, col, type: '阻擋玩家三連', priority: 600 };
    }
    board[row][col] = game.EMPTY;
  }
  
  // 6. 檢查 AI 是否能形成危險的三連
  for (const [row, col] of moves) {
    board[row][col] = game.AI;
    if (checkOpenThreeThreat(board, row, col, game.AI)) {
      board[row][col] = game.EMPTY;
      console.log(`⚡ AI 形成危險三連: (${row},${col})`);
      return { row, col, type: 'AI三連威脅', priority: 500 };
    }
    board[row][col] = game.EMPTY;
  }
  
  return null; // 沒有關鍵移動
}

// 分析棋盤威脅狀況
function analyzeBoardThreats(board) {
  const connections = analyzeConnections(board);
  const threats = analyzeThreat(board);
  
  return {
    playerThreats: threats.player,
    aiThreats: threats.ai,
    playerMaxConnection: connections.player,
    aiMaxConnection: connections.ai
  };
}

// 生成棋盤狀態的嵌入向量
async function generateBoardEmbedding(board, env) {
  try {
    // 將棋盤轉換為特徵描述
    const boardFeatures = extractBoardFeatures(board);
    console.log('棋盤特徵:', boardFeatures);
    
    // 使用 Cloudflare AI 生成嵌入向量
    const response = await env.AI.run('@cf/baai/bge-base-en-v1.5', {
      text: boardFeatures
    });
    
    const embedding = response.data[0];
    console.log(`生成嵌入向量成功，維度: ${embedding.length}`);
    
    return embedding;
  } catch (error) {
    console.error('生成棋盤嵌入向量失敗:', error);
    return null;
  }
}

// 提取棋盤特徵
function extractBoardFeatures(board) {
  let features = [];
  
  // 基本棋盤狀態
  const totalPieces = board.flat().filter(cell => cell !== 0).length;
  features.push(`total_pieces:${totalPieces}`);
  
  // 中心控制
  const centerControl = calculateCenterControl(board);
  features.push(`center_control:${centerControl}`);
  
  // 連線情況
  const connections = analyzeConnections(board);
  features.push(`player_max_connection:${connections.player}`);
  features.push(`ai_max_connection:${connections.ai}`);
  
  // 威脅分析
  const threats = analyzeThreat(board);
  features.push(`player_threats:${threats.player}`);
  features.push(`ai_threats:${threats.ai}`);
  
  // 棋型分析
  const patterns = analyzePatterns(board);
  features.push(`patterns:${patterns.join(',')}`);
  
  return features.join(' ');
}

// 計算中心控制
function calculateCenterControl(board) {
  const center = 7;
  let control = 0;
  for (let i = center - 2; i <= center + 2; i++) {
    for (let j = center - 2; j <= center + 2; j++) {
      if (board[i][j] === 2) control += 1; // AI 棋子
      else if (board[i][j] === 1) control -= 1; // 玩家棋子
    }
  }
  return control;
}

// 分析連線
function analyzeConnections(board) {
  const game = new GomokuGame();
  let playerMax = 0, aiMax = 0;
  
  for (let i = 0; i < 15; i++) {
    for (let j = 0; j < 15; j++) {
      if (board[i][j] !== 0) {
        const connections = countMaxConnection(board, i, j, board[i][j]);
        if (board[i][j] === 1) playerMax = Math.max(playerMax, connections);
        else aiMax = Math.max(aiMax, connections);
      }
    }
  }
  
  return { player: playerMax, ai: aiMax };
}

// 計算最大連線數
function countMaxConnection(board, row, col, player) {
  const directions = [[0, 1], [1, 0], [1, 1], [1, -1]];
  let maxConnection = 1;
  
  for (const [dx, dy] of directions) {
    let count = 1;
    
    // 正方向
    let r = row + dx, c = col + dy;
    while (r >= 0 && r < 15 && c >= 0 && c < 15 && board[r][c] === player) {
      count++;
      r += dx;
      c += dy;
    }
    
    // 反方向
    r = row - dx;
    c = col - dy;
    while (r >= 0 && r < 15 && c >= 0 && c < 15 && board[r][c] === player) {
      count++;
      r -= dx;
      c -= dy;
    }
    
    maxConnection = Math.max(maxConnection, count);
  }
  
  return maxConnection;
}

// 分析威脅
function analyzeThreat(board) {
  let playerThreats = 0, aiThreats = 0;
  
  for (let i = 0; i < 15; i++) {
    for (let j = 0; j < 15; j++) {
      if (board[i][j] === 0) {
        // 模擬下棋
        board[i][j] = 1;
        if (countMaxConnection(board, i, j, 1) >= 4) playerThreats++;
        board[i][j] = 2;
        if (countMaxConnection(board, i, j, 2) >= 4) aiThreats++;
        board[i][j] = 0;
      }
    }
  }
  
  return { player: playerThreats, ai: aiThreats };
}

// 分析棋型
function analyzePatterns(board) {
  const patterns = [];
  
  // 簡化的棋型識別
  for (let i = 0; i < 15; i++) {
    for (let j = 0; j < 15; j++) {
      if (board[i][j] !== 0) {
        const localPattern = getLocalPattern(board, i, j);
        patterns.push(localPattern);
      }
    }
  }
  
  return patterns.slice(0, 10); // 限制模式數量
}

// 獲取局部棋型
function getLocalPattern(board, row, col) {
  const pattern = [];
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      const r = row + i;
      const c = col + j;
      if (r >= 0 && r < 15 && c >= 0 && c < 15) {
        pattern.push(board[r][c]);
      } else {
        pattern.push(-1); // 邊界
      }
    }
  }
  return pattern.join('');
}

// 從 Vectorize 檢索相似棋局
async function retrieveSimilarGames(boardVector, env) {
  if (!boardVector) {
    console.log('沒有棋盤向量，跳過檢索');
    return [];
  }
  
  try {
    console.log(`開始檢索相似棋局，向量維度: ${boardVector.length}`);
    
    const results = await env.VECTORIZE.query(boardVector, {
      topK: 5,
      returnMetadata: true,
      returnValues: false
    });
    
    console.log(`找到 ${results.matches?.length || 0} 個相似棋局`);
    return results.matches || [];
  } catch (error) {
    console.error('檢索相似棋局失敗:', error);
    
    // 如果是維度錯誤，提供更詳細的錯誤信息
    if (error.message?.includes('dimensions')) {
      console.error('維度不匹配錯誤 - 請檢查 Vectorize 索引設定');
      console.error(`當前向量維度: ${boardVector.length}`);
    }
    
    return [];
  }
}

// 格式化相似棋局知識
function formatSimilarGames(similarGames) {
  if (!similarGames || similarGames.length === 0) {
    return '沒有找到相似的歷史棋局。';
  }
  
  let knowledge = '根據相似棋局的專家分析：\n';
  
  similarGames.forEach((game, index) => {
    const metadata = game.metadata;
    if (metadata) {
      knowledge += `棋局 ${index + 1}: `;
      knowledge += `勝者: ${metadata.winner}, `;
      knowledge += `關鍵策略: ${metadata.strategy || '控制中心'}, `;
      knowledge += `相似度: ${(game.score * 100).toFixed(1)}%\n`;
    }
  });
  
  return knowledge;
}

// 儲存棋譜到 Vectorize
async function saveGameToVectorize(board, winner, env) {
  try {
    console.log(`開始儲存棋譜，勝者: ${winner}`);
    
    // 生成棋盤的嵌入向量
    const boardVector = await generateBoardEmbedding(board, env);
    if (!boardVector) {
      console.error('無法生成棋盤向量，跳過儲存');
      return;
    }
    
    // 分析遊戲策略
    const strategy = analyzeGameStrategy(board, winner);
    
    // 創建遊戲記錄
    const gameId = generateGameId();
    const metadata = {
      winner: winner,
      strategy: strategy,
      timestamp: new Date().toISOString(),
      total_moves: board.flat().filter(cell => cell !== 0).length,
      game_type: 'gomoku'
    };
    
    console.log(`準備儲存棋譜: ${gameId}`, metadata);
    
    // 儲存到 Vectorize
    await env.VECTORIZE.upsert([{
      id: gameId,
      values: boardVector,
      metadata: metadata
    }]);
    
    console.log(`✅ 棋譜已成功儲存: ${gameId}, 勝者: ${winner}, 策略: ${strategy}`);
  } catch (error) {
    console.error('❌ 儲存棋譜失敗:', error);
    
    if (error.message?.includes('dimensions')) {
      console.error('維度不匹配 - 請重新創建 Vectorize 索引');
    }
  }
}

// 分析遊戲策略
function analyzeGameStrategy(board, winner) {
  const connections = analyzeConnections(board);
  const centerControl = calculateCenterControl(board);
  const threats = analyzeThreat(board);
  
  let strategy = [];
  
  // 根據最終狀態分析策略
  if (Math.abs(centerControl) > 3) {
    strategy.push('中心控制');
  }
  
  if (winner === 'ai' && connections.ai >= 4) {
    strategy.push('連線攻擊');
  } else if (winner === 'player' && connections.player >= 4) {
    strategy.push('連線攻擊');
  }
  
  if (threats.ai > threats.player) {
    strategy.push('多重威脅');
  } else if (threats.player > threats.ai) {
    strategy.push('防守反擊');
  }
  
  // 分析棋局階段
  const totalMoves = board.flat().filter(cell => cell !== 0).length;
  if (totalMoves < 20) {
    strategy.push('開局優勢');
  } else if (totalMoves < 50) {
    strategy.push('中盤戰術');
  } else {
    strategy.push('終局技巧');
  }
  
  return strategy.join(', ') || '基本策略';
}

// 生成遊戲 ID
function generateGameId() {
  const timestamp = Date.now();
  const random = Math.random().toString(36).substr(2, 9);
  return `gomoku_${timestamp}_${random}`;
}

// 輕量背景訓練（每 6 小時）
async function performLightTraining(env) {
  console.log('🔄 開始輕量訓練...');

  try {
    const newGames = await generateSelfPlayGames(env, 1);

    if (newGames.length > 0) {
      await uploadGamesToVectorize(newGames, env);
      console.log(`✅ 輕量訓練完成，新增 ${newGames.length} 局棋譜`);
    }
  } catch (error) {
    console.error('❌ 輕量訓練失敗:', error);
  }
}

// 深度背景訓練（每天）
async function performDeepTraining(env) {
  console.log('🧠 開始深度訓練...');

  try {
    const newGames = await generateSelfPlayGames(env, 3);

    if (newGames.length > 0) {
      await uploadGamesToVectorize(newGames, env);
      console.log(`✅ 深度訓練完成，新增 ${newGames.length} 局棋譜`);
    }
  } catch (error) {
    console.error('❌ 深度訓練失敗:', error);
  }
}

// AI 自我對戰生成棋局
async function generateSelfPlayGames(env, gameCount) {
  const games = [];
  
  for (let i = 0; i < gameCount; i++) {
    try {
      const game = simulateAIvsAI();
      if (game) {
        games.push(game);
        console.log(`🎮 完成第 ${i + 1} 局 AI 自我對戰`);
      }
    } catch (error) {
      console.error(`AI 自我對戰第 ${i + 1} 局失敗:`, error);
    }
  }
  
  return games;
}

// 模擬 AI vs AI 對戰（純傳統演算法，不消耗 Workers AI 額度與 subrequest）
function simulateAIvsAI() {
  const game = new GomokuGame();
  const board = Array(15).fill(null).map(() => Array(15).fill(0));
  const startTime = Date.now();
  const MAX_DURATION_MS = 30000; // 保護 cron 執行時間
  const maxMoves = 225;

  // 隨機開局增加棋譜多樣性（黑子先手，中心 5x5 內落 1~5 手）
  const center = 7;
  let currentPlayer = game.PLAYER;
  const openingMoves = 1 + Math.floor(Math.random() * 3) * 2;
  for (let i = 0; i < openingMoves; i++) {
    const r = center - 2 + Math.floor(Math.random() * 5);
    const c = center - 2 + Math.floor(Math.random() * 5);
    if (board[r][c] === game.EMPTY) {
      board[r][c] = currentPlayer;
      currentPlayer = currentPlayer === game.PLAYER ? game.AI : game.PLAYER;
    }
  }

  let moveCount = board.flat().filter(cell => cell !== game.EMPTY).length;

  while (moveCount < maxMoves) {
    if (Date.now() - startTime > MAX_DURATION_MS) {
      console.log('自我對戰超時，捨棄本局');
      return null;
    }

    // 20% 隨機手引入變化，避免兩個防守型 AI 互相封鎖導致 225 手平局
    let aiMove = null;
    if (Math.random() < 0.2) {
      const candidates = game.getPossibleMoves(board);
      if (candidates.length > 0) {
        const [r, c] = candidates[Math.floor(Math.random() * candidates.length)];
        aiMove = { row: r, col: c };
      }
    }

    if (!aiMove) {
      // getAIMove 固定以白子(2)視角思考，輪到黑子時先翻轉盤面再求最佳手
      const thinkingBoard = currentPlayer === game.AI ? board : swapBoardPerspective(board);
      aiMove = game.getAIMove(thinkingBoard);
    }

    if (!aiMove || board[aiMove.row][aiMove.col] !== game.EMPTY) {
      break;
    }

    board[aiMove.row][aiMove.col] = currentPlayer;
    moveCount++;

    if (game.checkWin(board, aiMove.row, aiMove.col, currentPlayer)) {
      // 與真實對局一致的標籤：黑子(1)=player、白子(2)=ai
      const winner = currentPlayer === game.PLAYER ? 'player' : 'ai';
      const strategy = analyzeGameStrategy(board, winner);

      return {
        board: board,
        winner: winner,
        strategy: `自我對戰, ${strategy}, 第${moveCount}手`
      };
    }

    currentPlayer = currentPlayer === game.PLAYER ? game.AI : game.PLAYER;
  }

  // 未分出勝負的棋局不寫入資料庫，避免錯誤標籤污染訓練資料
  console.log(`自我對戰未分出勝負（${moveCount} 手），跳過儲存`);
  return null;
}

// 翻轉棋盤視角（1↔2 互換），讓固定白子視角的演算法能替黑方思考
function swapBoardPerspective(board) {
  return board.map(row =>
    row.map(cell => {
      if (cell === 1) return 2;
      if (cell === 2) return 1;
      return 0;
    })
  );
}

// 簡化的棋局上傳函數 (僅供背景訓練使用)
async function uploadGamesToVectorize(games, env) {
  for (const game of games) {
    try {
      await saveGameToVectorize(game.board, game.winner, env);
    } catch (error) {
      console.error('上傳棋局失敗:', error);
    }
  }
}



// 生成遊戲 HTML
function getGameHTML() {
  return `<!DOCTYPE html>
<html lang="zh-TW">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>AI 五子棋遊戲</title>
    <style>
        body {
            font-family: 'Microsoft JhengHei', Arial, sans-serif;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            margin: 0;
            padding: 20px;
            min-height: 100vh;
            display: flex;
            flex-direction: column;
            align-items: center;
        }
        
        .game-container {
            background: white;
            border-radius: 15px;
            padding: 30px;
            box-shadow: 0 10px 30px rgba(0,0,0,0.3);
            max-width: 600px;
            width: 100%;
        }
        
        h1 {
            text-align: center;
            color: #333;
            margin-bottom: 20px;
            font-size: 2.5em;
            text-shadow: 2px 2px 4px rgba(0,0,0,0.1);
        }
        
        .game-info {
            text-align: center;
            margin-bottom: 20px;
            padding: 15px;
            background: #f8f9fa;
            border-radius: 10px;
            border-left: 5px solid #667eea;
        }
        
        .status {
            font-size: 1.2em;
            font-weight: bold;
            color: #333;
            margin-bottom: 10px;
        }
        
        .ai-status {
            font-size: 0.9em;
            color: #667eea;
            font-weight: bold;
            margin-top: 5px;
            padding: 5px 10px;
            background: rgba(102, 126, 234, 0.1);
            border-radius: 15px;
            display: inline-block;
        }
        
        .board {
            display: grid;
            grid-template-columns: repeat(15, 1fr);
            gap: 1px;
            background: #8B4513;
            padding: 10px;
            border-radius: 10px;
            margin: 20px auto;
            max-width: 450px;
            box-shadow: 0 5px 15px rgba(0,0,0,0.2);
        }
        
        .cell {
            width: 25px;
            height: 25px;
            background: #DEB887;
            border: 1px solid #8B4513;
            cursor: pointer;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 18px;
            transition: all 0.2s ease;
            position: relative;
        }
        
         .cell:hover:not(.disabled) {
             background: #F4A460;
             transform: scale(1.1);
         }
         
         .cell.disabled {
             cursor: not-allowed;
             opacity: 0.7;
         }
        
        .player {
            width: 20px;
            height: 20px;
            border-radius: 50%;
            background: #000;
            box-shadow: 0 2px 4px rgba(0,0,0,0.3);
            animation: placeStone 0.3s ease-out;
        }
        
        .ai {
            width: 20px;
            height: 20px;
            border-radius: 50%;
            background: #fff;
            border: 2px solid #333;
            box-shadow: 0 2px 4px rgba(0,0,0,0.3);
            animation: placeStone 0.3s ease-out;
        }
        
        @keyframes placeStone {
            0% { transform: scale(0); }
            50% { transform: scale(1.2); }
            100% { transform: scale(1); }
        }
        
        .controls {
            text-align: center;
            margin-top: 20px;
        }
        
        button {
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
            border: none;
            padding: 12px 24px;
            border-radius: 25px;
            cursor: pointer;
            font-size: 16px;
            font-weight: bold;
            transition: all 0.3s ease;
            box-shadow: 0 4px 15px rgba(0,0,0,0.2);
        }
        
        button:hover {
            transform: translateY(-2px);
            box-shadow: 0 6px 20px rgba(0,0,0,0.3);
        }
        
        button:active {
            transform: translateY(0);
        }
        
        .game-over {
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0,0,0,0.8);
            display: flex;
            align-items: center;
            justify-content: center;
            z-index: 1000;
        }
        
        .game-over-content {
            background: white;
            padding: 40px;
            border-radius: 20px;
            text-align: center;
            box-shadow: 0 20px 40px rgba(0,0,0,0.3);
            animation: popIn 0.5s ease-out;
        }
        
        @keyframes popIn {
            0% { transform: scale(0.5); opacity: 0; }
            100% { transform: scale(1); opacity: 1; }
        }
        
        .winner-message {
            font-size: 2em;
            margin-bottom: 20px;
            font-weight: bold;
        }
        
        .winner-player { color: #28a745; }
        .winner-ai { color: #dc3545; }
        .winner-draw { color: #ffc107; }
        
        .instructions {
            margin-top: 20px;
            padding: 15px;
            background: #e9ecef;
            border-radius: 10px;
            font-size: 14px;
            color: #666;
        }
        
        @media (max-width: 600px) {
            .game-container {
                padding: 15px;
                margin: 10px;
            }
            
            .board {
                max-width: 300px;
            }
            
            .cell {
                width: 18px;
                height: 18px;
                font-size: 14px;
            }
            
            .player, .ai {
                width: 14px;
                height: 14px;
            }
        }
    </style>
</head>
<body>
    <div class="game-container">
        <h1>🎯 AI 五子棋</h1>
        
        <div class="game-info">
            <div class="status" id="status">你的回合 - 點擊棋盤下棋</div>
            <div>你是黑子 ⚫ | AI 是白子 ⚪</div>
            <div id="ai-status" class="ai-status">🤖 Cloudflare AI + RAG + 自動學習</div>
        </div>
        
        <div class="board" id="board"></div>
        
        <div class="controls">
            <button onclick="newGame()">🔄 開始新遊戲</button>
        </div>
        
        <div class="instructions">
            <strong>遊戲規則：</strong><br>
            • 先連成五個棋子的一方獲勝<br>
            • 可以橫向、縱向或斜向連線<br>
            • 你是黑子先手，AI 是白子<br>
            • 點擊空白格子下棋
        </div>
    </div>

    <script>
        class GomokuUI {
            constructor() {
                this.BOARD_SIZE = 15;
                this.EMPTY = 0;
                this.PLAYER = 1;
                this.AI = 2;
                this.board = [];
                this.gameOver = false;
                this.playerTurn = true;
                this.isProcessing = false;
                
                this.initBoard();
                this.renderBoard();
            }
            
            initBoard() {
                this.board = [];
                for (let i = 0; i < this.BOARD_SIZE; i++) {
                    this.board[i] = [];
                    for (let j = 0; j < this.BOARD_SIZE; j++) {
                        this.board[i][j] = this.EMPTY;
                    }
                }
                this.gameOver = false;
                this.playerTurn = true;
                this.isProcessing = false;
            }
            
            renderBoard() {
                const boardElement = document.getElementById('board');
                boardElement.innerHTML = '';
                
                for (let i = 0; i < this.BOARD_SIZE; i++) {
                    for (let j = 0; j < this.BOARD_SIZE; j++) {
                        const cell = document.createElement('div');
                        cell.className = 'cell';
                        cell.dataset.row = i;
                        cell.dataset.col = j;
                        
                        if (this.board[i][j] === this.PLAYER) {
                            const stone = document.createElement('div');
                            stone.className = 'player';
                            cell.appendChild(stone);
                        } else if (this.board[i][j] === this.AI) {
                            const stone = document.createElement('div');
                            stone.className = 'ai';
                            cell.appendChild(stone);
                        }
                        
                        // 總是為空格子添加點擊事件
                        if (this.board[i][j] === this.EMPTY) {
                            cell.addEventListener('click', () => this.handleCellClick(i, j));
                            
                            // 如果遊戲結束或不是玩家回合或正在處理中，添加禁用樣式
                            if (this.gameOver || !this.playerTurn || this.isProcessing) {
                                cell.classList.add('disabled');
                            }
                        } else {
                            cell.classList.add('disabled');
                        }
                        
                        boardElement.appendChild(cell);
                    }
                }
            }
            
            updateCellStates() {
                // 更新所有空格子的可點擊狀態，而不重新渲染整個棋盤
                const cells = document.querySelectorAll('.cell');
                cells.forEach(cell => {
                    const row = parseInt(cell.dataset.row);
                    const col = parseInt(cell.dataset.col);
                    
                    if (this.board[row][col] === this.EMPTY) {
                        if (this.gameOver || !this.playerTurn || this.isProcessing) {
                            cell.classList.add('disabled');
                        } else {
                            cell.classList.remove('disabled');
                        }
                    }
                });
            }
            
            async handleCellClick(row, col) {
                if (this.gameOver || !this.playerTurn || this.isProcessing || this.board[row][col] !== this.EMPTY) {
                    return;
                }
                
                this.isProcessing = true;
                this.updateStatus('🤖 Cloudflare AI + RAG 正在分析棋局...');
                this.updateAIStatus('🧠 檢索相似棋局中...');
                this.updateCellStates(); // 禁用所有格子
                
                try {
                    const response = await fetch('/api/move', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                        },
                        body: JSON.stringify({
                            board: this.board,
                            playerMove: { row, col }
                        })
                    });
                    
                    const result = await response.json();
                    
                    if (result.error) {
                        alert(result.error);
                        this.isProcessing = false;
                        this.updateStatus('你的回合 - 點擊棋盤下棋');
                        this.updateCellStates();
                        return;
                    }
                    
                    this.board = result.board;
                    this.renderBoard(); // 重新渲染棋盤顯示新的棋子
                    
                    if (result.gameOver) {
                        this.gameOver = true;
                        this.updateAIStatus('🎯 遊戲結束');
                        this.showGameOver(result.winner, result.message);
                    } else {
                        this.playerTurn = true;
                        this.isProcessing = false;
                        this.updateStatus('你的回合 - 點擊棋盤下棋');
                        this.updateAIStatus('🤖 Cloudflare AI + RAG + 自動學習');
                        this.updateCellStates(); // 重新啟用空格子
                    }
                    
                } catch (error) {
                    console.error('請求失敗:', error);
                    alert('網路錯誤，請重試');
                    this.isProcessing = false;
                    this.updateStatus('你的回合 - 點擊棋盤下棋');
                    this.updateAIStatus('❌ AI 服務暫時不可用');
                    this.updateCellStates();
                }
            }
            
            updateStatus(message) {
                document.getElementById('status').textContent = message;
            }
            
            updateAIStatus(message) {
                document.getElementById('ai-status').textContent = message;
            }
            
            showGameOver(winner, message) {
                const overlay = document.createElement('div');
                overlay.className = 'game-over';
                
                const content = document.createElement('div');
                content.className = 'game-over-content';
                
                const messageEl = document.createElement('div');
                messageEl.className = \`winner-message winner-\${winner}\`;
                messageEl.textContent = message;
                
                const newGameBtn = document.createElement('button');
                newGameBtn.textContent = '🔄 再玩一局';
                newGameBtn.onclick = () => {
                    document.body.removeChild(overlay);
                    this.newGame();
                };
                
                content.appendChild(messageEl);
                content.appendChild(newGameBtn);
                overlay.appendChild(content);
                document.body.appendChild(overlay);
            }
            
            newGame() {
                this.initBoard();
                this.renderBoard();
                this.updateStatus('你的回合 - 點擊棋盤下棋');
                this.updateAIStatus('🤖 Cloudflare AI + RAG + 自動學習');
            }
        }
        
        // 初始化遊戲
        let game;
        
        function newGame() {
            game = new GomokuUI();
        }
        
        // 頁面載入時開始遊戲
        window.addEventListener('DOMContentLoaded', () => {
            newGame();
        });
    </script>
</body>
</html>`;
}
