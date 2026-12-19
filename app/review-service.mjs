// The preset never copies an environment credential into the page. A custom
// key is scoped to one explicit destination and dropped on a host change.
const $=id=>document.getElementById(id);
export function reviewConfig(api,changed){
 const preset=$('reviewPreset'),base=$('reviewBase'),model=$('reviewModel'),key=$('reviewKey'),fmt=$('reviewProtocol');
 const status=$('probeStatus'),probe=$('reviewProbe');
 let probing=false;
 const presetMode=()=>preset.value==='sol';
 const name=()=>presetMode()?'GPT-6.2 Sol':model.value.trim()||'自定义模型';
 const note=()=>status.textContent='测试只发送两张随机纯色图，可能产生接口费用。切换服务或地址会清空密钥。';
 const address=()=>presetMode()?'https://new.dragon3api.com/v1/responses':base.value.trim();
 const service=()=>presetMode()?{preset:'sol'}:{base:address(),protocol:fmt.value,model:model.value.trim(),key:key.value.trim()};
 const check=()=>{
  if(!presetMode()){
   if(!/^https:\/\/[A-Za-z0-9.-]+(?::443)?(?:\/[A-Za-z0-9._~-]+)*\/?$/.test(address())||address().includes('..'))return '请填写不带查询参数或密码的 HTTPS 服务地址。';
   if(!model.value.trim()||!key.value.trim())return '请填写模型 ID 和此服务的 API Key。'
  }
  return ''
 };
 function refresh(){
  for(const item of document.querySelectorAll('.reviewCustom'))item.hidden=presetMode();
  $('reviewName').textContent=presetMode()?'DragonAPI · '+name():fmt.selectedOptions[0].text+' · '+name();
  note();changed()
 }
 function clear(){key.value=''}
 function lock(v){$('reviewFields').disabled=v||probing}
 preset.onchange=base.oninput=fmt.onchange=()=>{clear();refresh()};
 model.oninput=refresh;key.oninput=note;
 probe.onclick=async()=>{
  if(check()){status.textContent=check();return}
  if(!confirm('用 '+name()+' 测试两张纯色图片？\n'+address()+'\n不使用录像，接口可能计费。'))return;
  const config=service();
  probing=true;lock(true);$('avPermit').disabled=true;status.textContent='正在核对两张测试图的颜色顺序…';
  try{
   const r=await api('dualProbe',{service:config,approved:true});
   status.textContent=r.status==='done'?'双图识别测试通过。尚未发送任何录像画面。':
    ({key:'密钥无效或未配置。',quota:'接口繁忙或额度不足。',vision:'没有正确读出两张色块，请检查模型是否支持多图。',format:'响应格式不匹配，请核对接口格式。'}[r.reason]||'连接失败，请核对地址与服务状态。')
  }catch{status.textContent='测试未通过，请核对 HTTPS 地址、接口格式和模型权限。'}
  finally{probing=false;lock(false);changed()}
 };
 function init(){refresh()}
 return {name,service,address,check,lock,clear,init,testing:()=>probing}
}
