const fs = require("node:fs");
const crypto = require("node:crypto");
const manifest = JSON.parse(fs.readFileSync("public/conferencia.json"));
for(const [file,hash] of Object.entries(manifest.arquivos)){
  if(crypto.createHash("sha256").update(fs.readFileSync("public/"+file)).digest("hex")!==hash)throw Error(file);
}
fs.cpSync("public","dist",{recursive:true});
console.log("Verified",Object.keys(manifest.arquivos).length);
