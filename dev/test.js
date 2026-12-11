const BW=require('../solver.js');
const data=BW.generate(7);
const c=data.clients;
console.log('n',c.length,'taps',c.reduce((a,x)=>a+x.taps,0),'keys',c.filter(x=>x.key).length);
const types={};c.forEach(x=>types[x.type]=(types[x.type]||0)+1);console.log(types);
const regs={};c.forEach(x=>regs[x.region]=(regs[x.region]||0)+1);console.log(regs);
const techs=['Kim','Gabriel','Donovan','Alan'].map(n=>({name:n,on:true,start:420,end:960,days:[]}));
function P(o){return Object.assign({techs,days:5,pause:30,svcBase:15,svcPerTap:4,roadFactor:1.35,vUrban:35,vHwy:85,returnBase:true,lPer100:13.5,fuelPrice:1.45,hourCost:35,hardWin:true,latePen:1.5,keyMode:'flex',keyDays:2,prioW:1,baseOrder:'size',iters:2500},o||{});}
for (const o of [{},{baseOrder:'near'},{keyMode:'early'},{keyMode:'early',baseOrder:'near'},{keyMode:'normal'},{days:4}]){
 const r=BW.solveAll({data,params:P(o)});
 const f=m=>`km ${m.km.toFixed(0)} desl ${m.travelH.toFixed(1)}h esp ${m.waitH.toFixed(1)}h rotas ${m.used} atend ${m.served} /dia ${m.perDay.toFixed(1)}`;
 console.log(JSON.stringify(o),r.ms+'ms','slots',r.slots);
 console.log(' base',f(r.baseline.m),'un',r.baseline.unserved.length);
 console.log(' opt ',f(r.opt.m),'un',r.opt.unserved.length, r.opt.unserved.map(u=>u.reason).join('; ').slice(0,200));
 console.log(' conv',f(r.conv.m),'un',r.conv.unserved.length);
}
