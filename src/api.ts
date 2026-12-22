import {dashboard} from './server.ts'
const {app,stop}=dashboard()
const server=app.listen(4173,'127.0.0.1',()=>console.log('http://127.0.0.1:4173'))
function close(){stop();server.close()}
process.once('SIGINT',close)
process.once('SIGTERM',close)
