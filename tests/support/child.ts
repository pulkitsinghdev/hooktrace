import {fileURLToPath} from 'node:url'

// Starts the real commands as separate processes. They use tsx, as in production.
// The coverage run records which lines each process executed. See coverage.mjs.
const dir=process.env.HOOKTRACE_CHILD_COVERAGE
export const loader=['--import',dir?new URL('child-loader.mjs',import.meta.url).href:import.meta.resolve('tsx')]
export const childEnv=(home:string,extra:Record<string,string>={}):Record<string,string>=>({PATH:process.env.PATH??'',HOME:home,...dir?{NODE_V8_COVERAGE:dir}:{},...extra})
export const project=fileURLToPath(new URL('../../',import.meta.url))
