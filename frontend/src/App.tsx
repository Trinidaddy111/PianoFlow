import {useEffect,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {mount} from './player'
import {synth} from './audio'
import {openReader} from './browserPdf'
import './App.css'
import './browserPdf.css'
function App(){
 const host=useRef<HTMLDivElement>(null)
 useEffect(()=>mount(host.current!,synth(),import.meta.env.PROD,import.meta.env.PROD?openReader:undefined),[])
 return <div ref={host}/>
}
createRoot(document.getElementById('root')!).render(<App/>)
