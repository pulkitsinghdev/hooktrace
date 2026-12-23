// Orders text by its code units on every computer. Locale rules would change digests and file lists between machines.
export const byText=(a:string,b:string)=>a<b?-1:a>b?1:0
