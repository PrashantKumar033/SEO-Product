import { fileURLToPath } from 'node:url';
const workspaceRoot=fileURLToPath(new URL('../../',import.meta.url));
const config={
  distDir:process.env.NEXT_DIST_DIR??'.next',
  turbopack:{root:workspaceRoot},
  outputFileTracingRoot:workspaceRoot,
  allowedDevOrigins:['audit.expert.test','visibility.expert.test'],
  logging:false,
  devIndicators:false,
  output:'standalone',
  poweredByHeader:false,
  serverExternalPackages:[],
  async headers(){return [{source:'/:path*',headers:[
    {key:'X-Content-Type-Options',value:'nosniff'},
    {key:'X-Frame-Options',value:'DENY'},
    {key:'Referrer-Policy',value:'strict-origin-when-cross-origin'},
    {key:'Permissions-Policy',value:'camera=(), microphone=(), geolocation=()'}
  ]}];}
};
export default config;
