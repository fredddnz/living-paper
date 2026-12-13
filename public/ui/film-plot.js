import { evaluate } from '../core/expr.js';
import { svg, clear } from './dom.js';

// This specific teaching note defines h and H in cm. Never infer what a symbol means in a new PDF.
const bounce = '49e7193cefe20b60f13c7abacb8569da0daa3c2f485ee696c8c731900af2caf6';
const ink = '#9adfff';
const gold = '#ffe08a';

export function filmPlot(digest, scene, expression) {
  const el = svg('svg',{class:'film-plot',viewBox:'0 0 380 108',role:'img'});
  const line = (x1,y1,x2,y2,color=ink) => svg('line',{x1,y1,x2,y2,stroke:color});
  const label = (x,y,text,anchor='start') => svg('text',{x,y,'text-anchor':anchor,fill:ink,'font-size':12},text);
  function rebound(h,H) {
    const floor = 91;
    const height = cm => floor - cm*.76;
    el.setAttribute('aria-label','Drop from '+h+' cm. First rebound to '+H+' cm.');
    const ball = svg('circle',{cx:190,cy:height(H),r:9,fill:gold});
    el.append(line(10,101,370,101,'#7ba3bc'),line(110,height(h),175,height(h)),
      label(103,height(h)+4,'Drop '+h+' cm','end'),line(205,height(H),258,height(H),gold),
      label(266,height(H)+4,'Peak '+H+' cm'),ball);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // Free fall followed by an upward flight under the same constant gravity, in slow motion.
    const fall = Math.sqrt(2*h/981), rise = Math.sqrt(2*H/981);
    const path = Array.from({length:91},(_,i)=>{
      const t = i/90*(fall+rise);
      const cm = t<fall ? h-490.5*t*t : H-490.5*(fall+rise-t)**2;
      return {transform:'translateY('+(height(cm)-height(H))+'px)'};
    });
    ball.animate(path,{duration:2400*(fall+rise),easing:'linear'});
  }
  function update(inputs, active, result) {
    clear(el);
    if (digest === bounce && scene.output === 'H' && inputs.h > 0 && result > 0) {
      rebound(inputs.h,result);
      return;
    }
    const {min,max} = scene.controls[active];
    const samples = Array.from({length:81},(_,i)=>{
      try { return evaluate(expression,{...inputs,[active]:min+(max-min)*i/80}); }
      catch { return null; }
    });
    const valid = [...samples,result].filter(Number.isFinite);
    el.setAttribute('aria-label',scene.output+' sampled as '+active+' varies from '+min+' to '+max);
    if (!valid.length) return;
    const lo = Math.min(...valid), hi = Math.max(...valid);
    if (!Number.isFinite(hi-lo)) return;
    const y = v => hi===lo ? 42 : 77-(v-lo)*69/(hi-lo);
    el.append(line(8,85,372,85,'#6596af'),label(8,104,String(min)),label(190,104,active,'middle'),label(372,104,String(max),'end'));
    // Dots avoid drawing a continuous line across poles or gaps in the domain.
    samples.forEach((v,i)=>{
      if (Number.isFinite(v)) el.append(svg('circle',{cx:8+364*i/80,cy:y(v),r:1.8,fill:ink}));
    });
    if (Number.isFinite(result)) el.append(svg('circle',{cx:8+364*(inputs[active]-min)/(max-min),cy:y(result),r:6,fill:gold}));
  }
  return {el,update};
}
