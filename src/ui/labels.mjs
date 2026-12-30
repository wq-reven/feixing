import {diameterKm} from '../astronomy/bodies.mjs';

export function createLabels(objects,state,select){
  const root=document.querySelector('#labels');
  let labelHover=-1,hidden=false,lastLayout=-Infinity,wasMoving=false,physical=false;
  objects.forEach((b,i)=>{
    const btn=document.createElement('button'),pin=document.createElement('span');
    btn.className='name';btn.innerHTML='<strong>'+b.name+'</strong><small></small>';
    b.caption=btn.lastChild;
    // Keep the leader in the same composited layer as its text. Its geometry
    // is local to the label and only changes when the placement changes.
    const group=document.createElementNS('http://www.w3.org/2000/svg','svg');
    group.setAttribute('aria-hidden','true');
    group.setAttribute('class','leader');
    group.innerHTML='<path/><circle r="1.6"/>';
    group.style.color=b.tint;
    btn.append(group);
    b.leader=group;
    b.diameter=diameterKm(b);
    btn.setAttribute('aria-label','近看'+b.name);
    btn.title='近看'+b.name;
    btn.style.setProperty('--tint',b.tint);
    pin.className='pin';pin.style.setProperty('--tint',b.tint);
    pin.hidden=btn.hidden=true;
    btn.onpointerenter=()=>{labelHover=i;state.hover=i};
    btn.onpointerleave=()=>{labelHover=-1;state.hover=-1};
    btn.onclick=()=>{labelHover=-1;state.hover=-1;select(i)};
    root.append(pin,btn);
    b.label=btn;b.pin=pin;b.lastDir=-1;
  });

  function pick(x,y,coarse=false){
    if(state.focus>=0)return -1;
    let best=Infinity,result=-1;
    objects.forEach((b,i)=>{
      if(!b.onScreen||b.blocked)return;
      const d=Math.hypot(x-b.screen.x,y-b.screen.y);
      let radius=b.px*(i===6?1.48:1);
      if(d>Math.max(coarse?19:10,radius+3))return;
      const score=d/(radius+4)+b.depth*.00005;
      if(score<best){result=i;best=score}
    });
    return result;
  }
  function layout(w,h,moving=false,level=0){
    const hide=state.focus>=0;
    if(physical!==state.physical){
      physical=state.physical;
      root.animate([{opacity:0},{opacity:1}],{duration:360,easing:'ease-in-out'});
      lastLayout=-Infinity;
    }
    if(hide&&hidden)return;
    hidden=hide;
    const now=performance.now();
    const reflow=!moving||!wasMoving||now-lastLayout>70;
    if(reflow)lastLayout=now;
    wasMoving=moving;
    const compact=w<=780||h<=500,small=w<=400;
    const top=compact?(h<=500?45:65):90, bottom=h-(h<=500?58:(w<=700?140:99));
    const detail=!compact&&w>1020&&h>580;
    const compare=state.scale===1&&!state.uniformTrip,spaced=(state.uniformTrip||state.accurate)&&!physical;
    root.classList.toggle('extended',detail);
    root.classList.toggle('compare',state.scale!==0);
    root.classList.toggle('spaced',spaced);
    const occupied=[],visible=[];
    if(spaced)occupied.push([0,h-196,compact?286:248,h-80]);
    for(const [i,b] of objects.entries()){
      b.blocked=false;
      if(!b.onScreen||hide||level>1.72&&i<5){
        if(!b.label.hidden)b.label.hidden=true;
        if(!b.pin.hidden)b.pin.hidden=true;
        continue;
      }
      const {x,y}=b.screen, radius=b.px;
      b.blocked=objects.some(c=>c!==b&&c.depth<b.depth&&c.onScreen&&Math.hypot(c.screen.x-x,c.screen.y-y)<c.px*.98-radius*.3);
      if(b.blocked){
        if(!b.label.hidden)b.label.hidden=true;
        if(!b.pin.hidden)b.pin.hidden=true;
        continue;
      }
      const hidePin=state.uniformTrip?(i===0||!state.names||radius>=1.45):state.scale!==0?(!state.names||radius>=1.45):radius>=2.45;
      if(b.pin.hidden!==hidePin)b.pin.hidden=hidePin;
      if(!b.pin.hidden)b.pin.style.transform=`translate3d(${x-3}px,${y-3}px,0)`;
      const rw=(i===6?2.23:1)*radius+2,rh=(i===6?1.27:1)*radius+2;
      occupied.push([x-rw,y-rh,x+rw,y+rh]);
      if(!state.names||(i===0&&!state.uniformTrip&&state.scale===0&&state.hover!==0&&!(detail&&state.galactic))) {
        if(!b.label.hidden)b.label.hidden=true;
        continue;
      }
      if(!reflow&&!b.label.hidden&&Math.abs(radius-b.labelRadius)<2){
        b.label.style.transform=`translate3d(${(x+b.labelDX).toFixed(2)}px,${(y+b.labelDY).toFixed(2)}px,0)`;
        continue;
      }
      visible.push(i);
    }
    if(labelHover>=0&&objects[labelHover].label.hidden){
      if(labelHover===state.hover)state.hover=-1;
      labelHover=-1;
    }
    for(const i of visible){
      const b=objects[i],x=b.screen.x,y=b.screen.y;
      const r=Math.max(4,Math.round(b.px*(i===6?1.53:1)*2)/2);
      const halfW=detail?(compare?Math.ceil(b.diameter.length*3.75)+6:i===0?47:39):(b.name.length*(small?12:compact?14:16))/2+(small?2:7), halfH=detail?20:spaced?15:compact?9:11;
      const edgeGap=compact?4:7;
      const dy=r+halfH+edgeGap;
      const dx=(i===6?r*1.83:r)+halfW+edgeGap;
      const relX=x-objects[0].screen.x,relY=y-objects[0].screen.y;
      const preferX=spaced&&Math.abs(relX)>2?Math.sign(relX):[1,-1,1,1,-1,1,-1,-1,1,-1][i];
      const preferY=spaced&&Math.abs(relY)>2?Math.sign(relY):[1,-1,1,-1,1,1,-1,1,-1,1][i];
      const sx=(r*.76+halfW+32+(i===6?19:0))*preferX,sy=(r*.69+21)*preferY;
      const choices=detail||spaced?[[sx,sy],[sx,-sy],[-sx,sy],[-sx,-sy],[sx,0],[-sx,0],[sx*.85,sy*1.65],[-sx*.85,sy*1.65],[sx*.85,-sy*1.65],[-sx*.85,-sy*1.65]]:
        [[0,dy],[0,-dy],[dx,0],[-dx,0],[dx*.88,dy*.87],[-dx*.88,dy*.87],[dx*.88,-dy*.87],[-dx*.88,-dy*.87]];
      if(spaced){
        // Inner orbits can all fit in a few pixels. Fan the leaders out
        // instead of moving the planets or magnifying their orbits.
        for(const row of [1.65,2.6,3.6])for(const sign of [1,-1]){
          const y=sign*preferY*row*halfH*2;
          choices.push([sx,y],[-sx,y],[sx*1.55,y],[-sx*1.55,y]);
        }
      }
      if(physical&&detail)choices.push([dx,0],[-dx,0],[0,-dy],[0,dy],[-dx*1.45,-dy*1.7],[dx*1.45,-dy*1.7]);
      if(physical&&!detail)choices.push([-dx*1.7,-dy],[dx*1.7,-dy]);
      let best=Infinity,placement;
      choices.forEach(([xx,yy],idx)=>{
        const X=x+xx,Y=y+yy, l=X-halfW,r=X+halfW,t=Y-halfH,bt=Y+halfH;
        if(l<3||r>w-3||t<3||bt>h-3)return;
        if(physical&&(t<top||bt>bottom||bt>h-166&&Math.abs(X-w/2)<230))return;
        let score=idx*.8;
        if(t<top&&(detail||l<190||r>w-(compact?218:445)))score+=65;
        if(bt>bottom&&(l<180||r>w-180||Math.abs(X-w/2)<205))score+=45;
        for(const [x1,y1,x2,y2] of occupied){
          const overlapX=Math.min(r,x2)-Math.max(l,x1),overlapY=Math.min(bt,y2)-Math.max(t,y1);
          if(overlapX>0&&overlapY>0)score+=24+overlapX*overlapY;
        }
        if(idx===b.lastDir)score-=1.15;
        if(score<best){placement=[X,Y,idx];best=score}
      });
      if(!placement||best>70){if(!b.label.hidden)b.label.hidden=true;continue}
      const [xx,yy,idx]=placement;b.lastDir=idx;
      occupied.push([xx-halfW,yy-halfH,xx+halfW,yy+halfH]);
      if(b.label.hidden)b.label.hidden=false;
      b.label.classList.toggle('hot',i===state.hover);
      const snap=n=>Math.round(n*devicePixelRatio)/devicePixelRatio;
      b.labelDX=xx-x-halfW;
      b.labelDY=yy-y-(detail?20:h<=500?13:15);
      b.labelRadius=b.px;
      if(b.halfW!==halfW){b.label.style.width=(2*halfW)+'px';b.halfW=halfW}
      const left=moving?xx-halfW:snap(xx-halfW),up=moving?y+b.labelDY:snap(y+b.labelDY);
      b.label.style.transform=`translate3d(${left}px,${up}px,0)`;
      if(detail||spaced){
        const side=Math.sign(xx-x)||1;
        b.label.classList.toggle('left',side===-1);
        const sub=compare?b.diameter:i===0?(state.accurate||state.uniformTrip?'日心原点':'230 km/s'):b.orbit.distanceAU.toFixed(2)+' AU';
        if(b.caption.textContent!==sub)b.caption.textContent=sub;
        const shape=idx+':'+r+':'+halfW+':'+spaced+':'+halfH+':'+preferX+':'+preferY;
        if(shape===b.shape)continue;
        b.shape=shape;
        const end=(1-side)*halfW;
        const elbow=end-side*14;
        const lineY=detail?20:h<=500?13:15;
        const dx=elbow+b.labelDX,dy=lineY+b.labelDY;
        const factor=(spaced?r:r+4)/Math.max(1,Math.hypot(dx,dy));
        const startX=dx*factor-b.labelDX,startY=dy*factor-b.labelDY;
        b.leader.firstChild.setAttribute('d',`M${startX} ${startY} L${elbow} ${lineY} H${end}`);
        b.leader.lastChild.setAttribute('cx',startX);
        b.leader.lastChild.setAttribute('cy',startY);
      }
    }
  }
  return {layout,pick};
}
