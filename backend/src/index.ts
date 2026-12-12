import mongoose from 'mongoose';
import { connect,config } from './config.js';
import { models } from './models.js';
import { app } from './app.js';
await connect();await Promise.all(models.map(model=>model.init()));
const server=app.listen(config.PORT,config.HOST,()=>console.log(`COMIX API listening on ${config.HOST}:${config.PORT}`));
let stopping=false;
function stop(){if(stopping)return;stopping=true;server.close(async()=>{await mongoose.disconnect();process.exit(0);});server.closeIdleConnections();}
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,stop);
process.on('message',(message:unknown)=>{if((message as {type?:string})?.type==='shutdown')stop();});
