// Texas Hold'em, in memory only. Server owns the deck, bets and payouts.
const {randomInt}=require('crypto');
const {opening,everyone,HOLD,think:pace}=require('./turns');
const START=1000,SB=5,BB=10,NAMES=['High Card','One Pair','Two Pair','Three of a Kind','Straight','Flush','Full House','Four of a Kind','Straight Flush'];
const val=c=>c%13===0?14:c%13+1,suit=c=>c/13|0;
function score5(h){
  const n={};for(const c of h)n[val(c)]=(n[val(c)]||0)+1;
  let k=Object.keys(n).map(Number).sort((a,b)=>n[b]-n[a]||b-a);
  const flush=h.every(c=>suit(c)===suit(h[0]));
  let run=k.length===5&&k[0]-k[4]===4;
  if(k.length===5&&k[0]===14&&k[1]===5){run=true;k=[5,4,3,2,1]}
  const cat=run&&flush?8:n[k[0]]===4?7:n[k[0]]===3&&n[k[1]]===2?6:flush?5:run?4:n[k[0]]===3?3:n[k[0]]===2&&n[k[1]]===2?2:n[k[0]]===2?1:0;
  let v=cat;for(let i=0;i<5;i++)v=v*15+(k[i]||0);
  return v;
}
const cat=v=>Math.floor(v/15**5),title=v=>cat(v)===8&&Math.floor(v/15**4)%15===14?'Royal Flush':NAMES[cat(v)];
const pack=(cat,k)=>{let v=cat;for(let i=0;i<5;i++)v=v*15+(k[i]||0);return v};
const straight=m=>{if(m&1<<14)m|=2;for(let h=14;h>=5;h--)if((m>>(h-4)&31)===31)return h;return 0};
const run=h=>h===5?[5,4,3,2,1]:[h,h-1,h-2,h-3,h-4];
function best(c){
  if(c.length===5)return score5(c);
  const n=new Array(15).fill(0),suits=[0,0,0,0],masks=[0,0,0,0];let all=0;
  for(const x of c){const v=val(x),s=suit(x);n[v]++;suits[s]++;masks[s]|=1<<v;all|=1<<v}
  const f=suits.findIndex(k=>k>=5);
  if(f>=0){const h=straight(masks[f]);if(h)return pack(8,run(h))}
  const by=[[],[],[],[],[]],ranks=[];
  for(let v=14;v>1;v--)if(n[v]){by[n[v]].push(v);ranks.push(v)}
  const others=(skip,k)=>ranks.filter(v=>!skip.includes(v)).slice(0,k);
  if(by[4].length){const q=by[4][0];return pack(7,[q,...others([q],1)])}
  const trip=by[3][0];
  if(trip){const pair=Math.max(by[3][1]||0,by[2][0]||0);if(pair)return pack(6,[trip,pair])}
  if(f>=0)return pack(5,ranks.filter(v=>masks[f]&1<<v).slice(0,5));
  const h=straight(all);if(h)return pack(4,run(h));
  if(trip)return pack(3,[trip,...others([trip],2)]);
  const [a,b]=by[2];
  if(b)return pack(2,[a,b,...others([a,b],1)]);
  if(a)return pack(1,[a,...others([a],3)]);
  return pack(0,ranks.slice(0,5));
}
function pots(seats){ // returns [{amount, eligible seat numbers}]
  const out=[];let prev=0;
  for(const lv of [...new Set(seats.map(s=>s.total).filter(x=>x))].sort((a,b)=>a-b)){
    const amount=seats.reduce((t,s)=>t+Math.min(s.total,lv)-Math.min(s.total,prev),0);
    const eligible=[0,1,2,3].filter(i=>!seats[i].folded&&seats[i].total>=lv);
    if(eligible.length)out.push({amount,eligible});else out[out.length-1].amount+=amount;
    prev=lv;
  }
  return out;
}
const shuffle=d=>{for(let i=d.length-1;i>0;i--){const j=randomInt(i+1);[d[i],d[j]]=[d[j],d[i]]}return d};
function equity(hole,board,foes,sims=120){ // Monte Carlo using only what this player can see
  const rest=[...Array(52).keys()].filter(c=>!hole.includes(c)&&!board.includes(c));let win=0;
  for(let n=0;n<sims;n++){
    const d=shuffle([...rest]),b=[...board,...d.splice(0,5-board.length)],mine=best([...hole,...b]);
    let top=0;for(let f=0;f<foes;f++)top=Math.max(top,best([...d.splice(0,2),...b]));
    win+=mine>top?1:mine===top?.5:0;
  }
  return win/sims;
}
const FACE={11:'J',12:'Q',13:'K',14:'A'},rank=v=>FACE[v]||String(v);
function holding(hole,board){
  if(board.length)return title(best([...hole,...board]));
  const [a,b]=hole.map(val).sort((x,y)=>y-x);
  return a===b?'Pair of '+rank(a)+'s':rank(a)+'-'+rank(b)+(suit(hole[0])===suit(hole[1])?' suited':'');
}
function draws(hole,board){ // unseen cards that would give you a straight or better draw hand next
  const out={};
  if(board.length<3||board.length>4||cat(best([...hole,...board]))>=4)return out;
  for(let c=0;c<52;c++){
    if(hole.includes(c)||board.includes(c))continue;
    const k=cat(best([...hole,...board,c]));
    if((k===4||k===5||k===8)&&(board.length<4||cat(score5([...board,c]))<k))out[NAMES[k]]=(out[NAMES[k]]||0)+1;
  }
  return out;
}
module.exports=io=>{
  const nsp=io.of('/poker'),tables=new Map();
  const bot=i=>({name:'Bot '+(i+1),av:'🤖',bot:true,chips:START,hole:[],bet:0,total:0,folded:true});
  const can=s=>!s.folded&&s.chips>0;
  const wait=(t,ms,fn)=>{clearTimeout(t.timer);t.timer=setTimeout(fn,ms)};
  function hint(t,i,pot){ // built only from this player's own cards and the board
    const s=t.seats[i];
    if(s.folded||s.hole.length!==2)return null;
    const name=holding(s.hole,t.board);
    if(t.turn===null)return{name,rank:t.board.length?cat(best([...s.hole,...t.board])):null};
    const foes=t.seats.filter((x,j)=>j!==i&&!x.folded).length,key=[...s.hole,...t.board,foes].join();
    if(s.memo?.key!==key)s.memo={key,odds:equity(s.hole,t.board,foes,300),draws:draws(s.hole,t.board)};
    const {odds}=s.memo,h={name,foes,odds:Math.round(odds*100),draws:s.memo.draws,
      rank:t.board.length?cat(best([...s.hole,...t.board])):+(val(s.hole[0])===val(s.hole[1]))};
    if(t.turn===i){
      const owe=Math.min(t.cur-s.bet,s.chips),need=owe?owe/(pot+owe):0;
      const raise=!s.acted&&s.chips>owe&&t.seats.some((x,j)=>j!==i&&can(x)),strong=Math.min(.75,1.6/(foes+1));
      h.need=Math.round(need*100);
      h.advice=raise&&odds>strong?'Raise':!owe?'Check':odds>need+.03?'Call':'Fold';
    }
    return h;
  }
  function send(t){
    const pot=t.seats.reduce((a,s)=>a+s.total,0);
    t.seats.forEach((me,you)=>{
      for(const p of [me,me.next]){
        if(!p||!p.id)continue;
        const seated=p===me,s=me;
        const owe=Math.min(t.cur-s.bet,s.chips);
        nsp.to(p.id).emit('state',{code:t.code,you,opening:t.opening,handNum:t.handNum||0,hint:seated?hint(t,you,pot):null,waiting:!seated,phase:t.phase,board:t.board,pot,log:t.log||[],button:t.button,turn:t.turn,msg:t.msg,
          legal:seated&&t.turn===you?{owe,min:Math.min(t.cur+t.min,s.bet+s.chips),max:s.bet+s.chips,raise:!s.acted&&s.chips>owe&&t.seats.some((x,i)=>i!==you&&can(x))}:null,
          seats:t.seats.map((x,i)=>({name:x.name,av:x.av,bot:x.bot,chips:x.chips,bet:x.bet,status:x.status,
            cards:!x.hole.length?[]:(i===you&&seated)||(t.show&&!x.folded)?x.hole:[-1,-1]}))});
      }
    });
  }
  function start(t){
    t.seats=t.seats.map((s,i)=>{
      if(s.next)return {...bot(i),...s.next,bot:false};
      if(s.gone&&Date.now()-s.gone>60000)return bot(i);
      return s;
    });
    for(const s of t.seats){if(s.chips<=0)s.chips=START;Object.assign(s,{hole:[],bet:0,total:0,folded:false,acted:false,status:'Waiting'})}
    t.deck=shuffle([...Array(52).keys()]);t.board=[];t.show=false;t.log=[...(t.log||[]),'— New hand —'].slice(-30);t.msg='';t.phase='Pre-Flop';
    t.handNum=(t.handNum||0)+1;
    t.button=(t.button+1)%4;
    if(!t.opening){t.opening=opening(everyone(t.seats));t.button=(t.opening.seat+1)%4} // first to act sits 3 after the button
    t.cur=BB;t.min=BB;
    for(const s of t.seats)s.hole=[t.deck.pop(),t.deck.pop()];
    put(t.seats[(t.button+1)%4],SB);put(t.seats[(t.button+2)%4],BB);
    next(t,(t.button+2)%4);
  }
  function put(s,n){n=Math.min(n,s.chips);s.chips-=n;s.bet+=n;s.total+=n;if(!s.chips)s.status='All-In'}
  function next(t,from){
    if(t.seats.filter(s=>!s.folded).length===1)return end(t);
    const able=t.seats.filter(can);
    for(let k=1;k<=4;k++){
      const i=(from+k)%4,s=t.seats[i];
      if(!can(s)||(s.acted&&s.bet===t.cur))continue;
      if(able.length===1&&s.bet>=t.cur)break;
      t.turn=i;s.status=s.bot?'Thinking':'Your Turn';
      if(s.bot)wait(t,pace(),()=>think(t,i));
      else wait(t,s.gone?1000:30000,()=>act(t,i,s.bet<t.cur?'fold':'call'));
      return send(t);
    }
    if(t.board.length===5)return end(t);
    t.board.push(...t.deck.splice(0,t.board.length?1:3));
    t.phase={3:'Flop',4:'Turn',5:'River'}[t.board.length];t.cur=0;t.min=BB;t.turn=null;
    for(const s of t.seats){s.bet=0;s.acted=false;if(can(s))s.status='Waiting'}
    if(t.seats.filter(can).length<2){send(t);return wait(t,500,()=>next(t,t.button))}
    next(t,t.button);
  }
  function act(t,i,move,to){
    if(t.turn!==i)return;
    const s=t.seats[i],owe=t.cur-s.bet;
    if(move==='allin'){move=s.bet+s.chips>t.cur?'raise':'call';to=s.bet+s.chips}
    if(move==='fold'){s.folded=true;s.status='Folded'}
    else if(move==='call'){s.status=owe?'Called':'Checked';put(s,owe)}
    else if(move==='raise'){
      const max=s.bet+s.chips;
      if(s.acted||!Number.isInteger(to)||to>max||to<=t.cur||(to<t.cur+t.min&&to!==max))return;
      s.status='Raised';put(s,to-s.bet);
      if(to-t.cur>=t.min){t.min=to-t.cur;for(const x of t.seats)x.acted=false}
      t.cur=to;
    }else return;
    t.log.push(s.name+' → '+s.status+(move==='raise'?' to ₱'+to:move==='call'&&owe?' ₱'+Math.min(owe,s.total):''));t.log=t.log.slice(-30);
    s.acted=true;t.turn=null;next(t,i);
  }
  function think(t,i){
    const s=t.seats[i],owe=Math.min(t.cur-s.bet,s.chips),pot=t.seats.reduce((a,x)=>a+x.total,0),foes=t.seats.filter((x,j)=>j!==i&&!x.folded).length;
    let e;
    if(t.level==='Advanced')e=equity(s.hole,t.board,foes);
    else if(!t.board.length){const [a,b]=s.hole.map(val);e=a===b?.5+a/40:(a+b)/50+(suit(s.hole[0])===suit(s.hole[1])?.05:0)}
    else e=[.15,.45,.65,.75,.8,.85,.92,.97,1][cat(best([...s.hole,...t.board]))];
    if(t.level==='Easy')e+=randomInt(40)/100-.1;
    const strong=t.level==='Advanced'?1.6/(foes+1):.65;
    if(e>.9&&randomInt(3)===0)return act(t,i,'allin');
    if(!s.acted&&e>strong&&t.level!=='Easy'&&randomInt(2)){
      const to=Math.min(s.bet+s.chips,t.cur+Math.max(t.min,pot>>1));
      if(to>t.cur)return act(t,i,'raise',to);
    }
    act(t,i,stays(e,owe,pot,t.level)?'call':'fold');
  }
  // Bots like to see it through: cheap calls are always made, and even a poor hand folds to a big bet only some of the time.
  function stays(e,owe,pot,level){
    if(!owe||owe<=BB*5)return true;
    if(e+.05>owe/(pot+owe))return true;
    return randomInt(100)>=({Easy:20,Advanced:55}[level]??35); // chance of folding, in percent
  }
  function end(t){
    t.turn=null;const live=t.seats.filter(s=>!s.folded);t.show=live.length>1;
    const score=t.seats.map(s=>t.show&&!s.folded?best([...s.hole,...t.board]):0),won=new Set();
    for(const p of pots(t.seats)){
      const top=Math.max(...p.eligible.map(i=>score[i]));
      const w=p.eligible.filter(i=>score[i]===top).sort((a,b)=>(a-t.button+3)%4-(b-t.button+3)%4);
      w.forEach((i,k)=>{t.seats[i].chips+=Math.floor(p.amount/w.length)+(k<p.amount%w.length?1:0);if(p.eligible.length>1||live.length===1)won.add(i)});
    }
    t.msg=[...won].map(i=>t.seats[i].name+(t.show?' ('+title(score[i])+')':'')).join(', ')+' won';
    for(const i of won)t.seats[i].status='Winner';
    for(const s of t.seats){s.total=0;s.bet=0}
    t.phase=t.show?'Showdown':'Hand over';t.ended=Date.now();send(t);
  }
  nsp.on('connection',sock=>{
    let t,token;
    const find=()=>t.seats.findIndex(s=>s.token===token||s.next?.token===token);
    sock.on('join',m=>{
      if(t||!m||typeof m.token!=='string'||m.token.length<8)return;
      const code=String(m.code||'MAIN').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,8)||'MAIN';
      let table=tables.get(code);
      if(!table&&m.create===false)return sock.emit('missing');
      if(!table){
        if(tables.size>=100)return sock.emit('full');
        table={code,seats:[0,1,2,3].map(bot),board:[],phase:'Starting soon',button:randomInt(4),turn:null,cur:0,min:BB,
          level:['Easy','Advanced'].includes(m.level)?m.level:'Normal'};
        tables.set(code,table);wait(table,+process.env.NEXT||200,()=>start(table));
      }
      token=m.token.slice(0,40);
      const old=table.seats.map(s=>s.next?.token===token?s.next:s).find(s=>s.token===token);
      const av=typeof m.av==='string'&&(m.av.length<9||(m.av.length<20000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(m.av)))?m.av:'😎';
      if(old){old.id=sock.id;old.gone=0;clearTimeout(table.empty)}
      else{
        const i=table.seats.findIndex(s=>s.bot&&!s.next);
        if(i<0)return sock.emit('full');
        const p={token,id:sock.id,name:String(m.name||'Player').slice(0,12),av,chips:START};
        if(table.phase==='Starting soon')table.seats[i]={...bot(i),...p,bot:false};else table.seats[i].next=p;
        clearTimeout(table.empty);
      }
      t=table;send(t);
    });
    sock.on('move',(m,to)=>{if(t){const i=find();if(i>=0&&!t.seats[i].next)act(t,i,m,to)}});
    sock.on('nextRound',()=>{if(t&&(t.phase==='Showdown'||t.phase==='Hand over')&&Date.now()-(t.ended||0)>=HOLD)start(t)});
    sock.on('disconnect',()=>{
      if(!t)return;const i=find();if(i<0)return;
      const s=t.seats[i].next?.token===token?t.seats[i].next:t.seats[i];
      if(s.id!==sock.id)return;
      s.id=null;s.gone=Date.now();
      if(t.seats.every(x=>(x.bot||!x.id)&&!x.next?.id))t.empty=setTimeout(()=>{clearTimeout(t.timer);tables.delete(t.code)},60000);
    });
  });
  return ()=>[...tables.keys()];
};
Object.assign(module.exports,{best,title,pots});
