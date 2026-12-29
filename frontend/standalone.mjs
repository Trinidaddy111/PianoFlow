import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
const read=file=>readFileSync(file,'utf8')
const js=['model','timeline','roll','musicxml','importer','notation','review','audio','welcome','player'].map(name=>read('dist/offline/'+name+'.js').replace(/^import .*$/gm,'').replace(/^export /gm,'')).join('\n')
const template=read('index.html')
if(process.argv.includes('--public')){
  // Only these assets are served. Never publish dist, which also contains browser test profiles.
  const out='../vercel-site/public/'
  mkdirSync(out,{recursive:true})
  writeFileSync(out+'index.html',template.replace('</head>','<link rel="stylesheet" href="./player.css"></head>')
    .replace(/<script.*<\/script>/,'<script defer src="./player.js"></script>'))
  writeFileSync(out+'player.css',read('src/App.css'))
  writeFileSync(out+'player.js',"'use strict';\n"+js+'\nmount(document.getElementById("root"),synth(),true)\n')
}else{
  writeFileSync('PianoFlow.html',template.replace(/<script.*<\/script>/,()=>'<style>'+read('src/App.css')+'</style><script>'+js+'\nmount(document.getElementById("root"),synth())</script>'))
}
