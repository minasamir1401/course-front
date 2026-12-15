// Real React editors/renderers in Chromium; isolated from all platform data.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict');
const {chromium} = require('@playwright/test');
async function main() {
  const root = path.resolve(__dirname, '..'), output = path.resolve(root, '../artifacts/interactive-widgets');
  fs.mkdirSync(output, {recursive:true});
  const loader = path.join(output, 'loader.cjs'), empty = path.join(output, 'empty.cjs'), context = path.join(output, 'context.cjs');
  fs.writeFileSync(loader, `module.exports = source => require(${JSON.stringify(require.resolve('typescript'))}).transpileModule(source, {compilerOptions:{module:99,jsx:4,target:9,esModuleInterop:true}}).outputText;`);
  fs.writeFileSync(empty, 'module.exports = () => "module.exports = {};";');
  fs.writeFileSync(context, 'exports.useLanguage=()=>({language:window.testLanguage||"en",t:key=>key});exports.useNotification=()=>({showToast:()=>{}});');
  const entry = path.join(output, 'entry.tsx');
  const widget = (area, name) => JSON.stringify(path.join(root, 'src/components', area, name + '.tsx').replaceAll('\\','/'));
  fs.writeFileSync(entry, `import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import Flash from ${widget('interactive-question-renderer/renderers','FlashCardRenderer')};
import Swipe from ${widget('interactive-question-renderer/renderers','SwipeSortRenderer')};
import MathEquation from ${widget('interactive-question-renderer/renderers','MathEquationRenderer')};
import UnifiedRenderer from ${JSON.stringify(path.join(root, 'src/components/InteractiveQuestionRenderer.tsx').replaceAll('\\','/'))};
import {canConfirmQuestion,questionConfirmLabel} from ${JSON.stringify(path.join(root,'src/lib/questionInteraction.ts').replaceAll('\\','/'))};
import FlashEditor from ${widget('InteractiveQuestionEditor/editors','FlashCardEditor')};
import SwipeEditor from ${widget('InteractiveQuestionEditor/editors','SwipeSortEditor')};
import MathEditor from ${widget('InteractiveQuestionEditor/editors','MathEquationEditor')};
function App(){const[q,setQ]=useState<any>({type:'FLASH_CARD',options:{front:'Ready',back:'Ready'}});const[value,setValue]=useState('');const[lang,setLang]=useState('en');
window.setFixture=(question,language,answer='')=>{window.testLanguage=language;setQ(question);setLang(language);setValue(answer)};
const Renderer=UnifiedRenderer;const Editor={FLASH_CARD:FlashEditor,SWIPE_SORT:SwipeEditor,MATH_EQUATION:MathEditor}[q.type];
return <><section data-editor>{Editor&&<Editor key={q.id+'editor'+lang} question={q} language={lang} updateQuestionData={(options,correctAnswer)=>setQ({...q,options:JSON.stringify(options),correctAnswer:typeof correctAnswer==='string'?correctAnswer:JSON.stringify(correctAnswer)})}/>}</section>
<section data-renderer><Renderer key={q.id+lang} question={q} value={value} onChange={setValue} language={lang}/></section><button data-confirm disabled={!canConfirmQuestion(q,value,lang)}>{questionConfirmLabel(q,lang)}</button><output data-answer>{value}</output><pre data-question>{JSON.stringify(q)}</pre></>}
createRoot(document.getElementById('root')).render(<App/>);`);
  const compiled = require('next/dist/compiled/webpack/webpack'); const webpack = compiled.webpack;
  await new Promise((resolve,reject)=>webpack({mode:'development',context:root,entry,output:{path:output,filename:'bundle.js',publicPath:'/'},devtool:false,
    resolve:{extensions:['.tsx','.ts','.js'],modules:[path.join(root,'node_modules'),'node_modules'],alias:{'@':path.join(root,'src'),'@/contexts/LanguageContext':context,'@/context/NotificationContext':context},fallback:{fs:false,path:false}},
    module:{rules:[{test:/\.tsx?$/,use:loader},{test:/\.css$/,use:empty},{test:/\.(woff2?|ttf)$/,type:'asset/resource'}]},plugins:[new webpack.DefinePlugin({'process.env':JSON.stringify({NODE_ENV:'development'})})]},(error,stats)=>error||stats.hasErrors()?reject(error||Error(stats.toString({all:false,errors:true}))):resolve()));
  let browser, server;
  try {
    server=http.createServer((req,res)=>{if(req.url==='/'){res.setHeader('content-type','text/html; charset=utf-8');res.end('<div id="root"></div><script src="/bundle.js"></script>');return;}const file=path.resolve(output,'.'+req.url.split('?')[0]);if(!file.startsWith(output+path.sep)||!fs.existsSync(file)){res.writeHead(404).end();return;}res.setHeader('content-type',file.endsWith('.js')?'text/javascript; charset=utf-8':'application/octet-stream');fs.createReadStream(file).pipe(res);});
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
    const page=await browser.newPage({viewport:{width:390,height:844}}), errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto('http://127.0.0.1:'+server.address().port);await page.waitForFunction(()=>typeof window.setFixture==='function');
    const set=async(q,lang,value='')=>{await page.evaluate(({q,lang,value})=>window.setFixture(q,lang,value),{q,lang,value});await page.waitForFunction(id=>JSON.parse(document.querySelector('[data-question]').textContent).id===id,q.id);};
    for(const lang of ['ar','en']) {
      await set({id:'flash-'+lang,type:'FLASH_CARD',optionsEn:'[]',options:JSON.stringify([{front:'H2O',back:'Water'},{front:'NaCl',back:'Salt'}])},lang);
      const renderer=page.locator('[data-renderer]'), editor=page.locator('[data-editor]');
      assert.equal(await page.locator('[data-confirm]').innerText(),lang==='ar'?'إنهاء المراجعة':'Finish Review');
      assert.equal(await page.locator('[data-confirm]').isDisabled(),true);
      await renderer.getByRole('button',{name:/H2O/}).click();await renderer.getByText('Water',{exact:true}).waitFor();
      assert.equal(await page.locator('[data-confirm]').isDisabled(),true);
      await renderer.getByRole('button',{name:lang==='ar'?'البطاقة التالية':'Next card',exact:true}).click();
      await renderer.getByRole('button',{name:/NaCl/}).click();await renderer.getByText('Salt',{exact:true}).waitFor();
      assert.deepEqual(JSON.parse(await page.locator('[data-answer]').innerText()).reviewed,[0,1]);
      assert.equal(await page.locator('[data-confirm]').isDisabled(),false);
      await editor.getByRole('button',{name:lang==='ar'?'إضافة بطاقة':'Add card',exact:true}).click();
      assert.equal(await editor.locator('textarea').count(),6);
      await editor.locator('textarea').nth(4).fill('Third');await editor.locator('textarea').nth(5).fill('Answer');
      assert.equal(JSON.parse(await page.locator('[data-question]').innerText()).options.includes('Third'),true);
      await set({id:'swipe-'+lang,type:'SWIPE_SORT',options:{leftCategory:'Fruit',rightCategory:'Vegetable',choices:['Apple','Carrot']},correctAnswer:'{"Apple":"left","Carrot":"right"}'},lang,'{"Apple":"left"}');
      await renderer.getByText('Carrot',{exact:true}).waitFor();await renderer.getByRole('button',{name:/Vegetable/}).click();
      assert.deepEqual(JSON.parse(await page.locator('[data-answer]').innerText()),{Apple:'left',Carrot:'right'});
      await set({id:'swipe-gesture-'+lang,type:'SWIPE_SORT',options:{leftGroup:'Fruit',rightGroup:'Vegetable',items:['Apple','Carrot']}},lang);
      const card=renderer.getByText('Apple',{exact:true}), rect=await card.boundingBox();
      await page.mouse.move(rect.x+rect.width/2+60,rect.y+5);await page.mouse.down();await page.mouse.move(rect.x+rect.width/2-60,rect.y+5);await page.mouse.up();
      await renderer.getByText('Carrot',{exact:true}).waitFor();
      await set({id:'math-'+lang,type:'MATH_EQUATION',options:{choices:['3x + 5 = 20']},correctAnswer:'5'},lang);
      await renderer.getByText('3x + 5 = 20',{exact:true}).waitFor();await renderer.locator('input[type="text"]').first().fill('5');
      assert.equal(await page.locator('[data-answer]').innerText(),'5');
      await renderer.getByTitle('إدراج معادلة رياضية (Insert Math Equation)').click();await page.locator('math-field').waitFor();
      console.log('PASS: flash editor/flip/multi-card completion, resumed swipe/click/gesture and math input/dialog in '+lang);
      await page.screenshot({path:path.join(output,'widgets-'+lang+'.png'),fullPage:true});
      await set({id:'essay-'+lang,type:'ESSAY',text:'Explain your reasoning'},lang);
      const response=renderer.getByRole('textbox',{name:lang==='ar'?'إجابتك المقالية':'Your essay answer'});
      assert.equal(await page.locator('[data-confirm]').isDisabled(),true);
      const essay='First line\nالسطر الثاني <script>window.essayInjected=true</script>';
      await response.fill(essay);assert.equal(await page.locator('[data-answer]').textContent(),essay);
      assert.equal(await page.evaluate(()=>window.essayInjected),undefined);
      assert.equal(await page.locator('[data-confirm]').isDisabled(),false);
      await set({id:'saved-essay-'+lang,type:'ESSAY'},lang,essay);assert.equal(await response.inputValue(),essay);
      console.log('PASS: essay multiline input/restoration and flash review confirmation semantics in '+lang);
      await page.reload();await page.waitForFunction(()=>typeof window.setFixture==='function');
    }
    assert.deepEqual(errors,[],'No runtime errors in the actual widgets');
  } finally {await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));}
}
main().then(()=>process.exit(0)).catch(error=>{console.error(error.stack);process.exit(1);});
