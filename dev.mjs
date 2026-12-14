import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const services = {
  brain: ['backend/task1-knowledge-brain', 8001],
  sow: ['backend/task3-meeting-to-sow', 8003],
  inbox: ['services/task2-inbox-agent'],
  frontend: ['frontend'],
}
const targets = process.argv.slice(2)
const children = []
for (const name of targets.length ? targets : Object.keys(services)) {
  if (!Object.hasOwn(services, name)) throw new Error('Unknown service ' + name)
  const [cwd, port] = services[name]
  if (port && !/^app\s*[:=]/m.test(readFileSync(cwd + '/app/main.py', 'utf8'))) {
    console.log(name + ' skipped until app/main.py defines app')
    continue
  }
  const python = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python'
  const command = port ? fileURLToPath(new URL(cwd + '/' + python, import.meta.url)) : process.execPath
  const args = port
    ? ['-m', 'uvicorn', 'app.main:app', '--reload', '--port', String(port),
       ...(existsSync('.env') ? ['--env-file', '../../.env'] : [])]
    : name === 'frontend' ? ['node_modules/vite/bin/vite.js']
    : ['--env-file-if-exists=../../.env', '--import', 'tsx', '--watch', 'src/index.ts']
  const child = spawn(command, args, {cwd, stdio:'inherit'})
  children.push(child)
  child.on('error', error => { console.error(error.message); process.exitCode = 1 })
  child.on('exit', code => { if (code) process.exitCode = code })
}
for (const signal of ['SIGINT','SIGTERM']) {
  process.on(signal, () => children.forEach(child => child.kill()))
}
