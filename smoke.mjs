import {readFileSync,writeFileSync} from 'node:fs'
const local=name=>new URL(name,import.meta.url)
const read=name=>readFileSync(local(name),'utf8')
const test=read('fixtures.txt').replace('clearInterval(timer)',"clearInterval(timer);document.title=document.body.dataset.test==='ok'?'PASS':'FAIL '+document.body.dataset.test")
writeFileSync(local('smoke.html'),read('index.html').replace('</html>',()=>test+'\n</html>'))
console.log('Open smoke.html in Edge and check the page title.')
