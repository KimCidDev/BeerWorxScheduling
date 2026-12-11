const BWS=require('../solver.js');
const accounts=require('./accounts.public.json');
const techs=['Kim','Gabriel','Donovan','Alan'].map(n=>({name:n,on:true,start:'06:00',end:'15:30'}));
const rules=[{on:true,tech:'Kim',from:'2027-01-01',to:'2027-01-31',days:[],type:'start_after',start:'08:00'}];
const P=o=>Object.assign({from:'2027-01-04',to:'2027-01-29',sat:false,pause:30,svcBase:35,svcPerTap:5.5,useRecorded:true,roadFactor:1.35,vUrban:35,vHwy:90,returnBase:true,lPer100:13.5,fuelPrice:1.45,hourCost:35,hardWin:true,latePen:1.5,keyMode:'wildcard',earlyDays:5,converge:false,prioW:1,iters:5000},o||{});
const f=m=>`km ${m.km.toFixed(0)} drive ${m.travelH.toFixed(1)}h svc ${m.svcH.toFixed(1)}h wait ${m.waitH.toFixed(1)}h days ${m.used} served ${m.served}/${m.due} night ${m.night} un ${m.unserved}`;
for (const [o,ru] of [[{},rules],[{keyMode:'early'},rules],[{keyMode:'normal'},rules],[{converge:true},rules],[{},rules.concat([{on:true,tech:'Donovan',from:'2027-01-04',to:'2027-01-29',days:[1,3],type:'extra',start:'20:00',end:'23:59'}])]]){
 const t=Date.now(); const p=BWS.solve({accounts,techs,rules:ru,params:P(o)});
 console.log(JSON.stringify(o),Date.now()-t+'ms','slots',p.slots,'notDue',p.notDue.length); console.log(' ',f(p.m)); if(p.unserved.length) console.log('  ',p.unserved.slice(0,4).map(u=>u.id+':'+u.reason).join(' | '));
}
