import { Controller,Get,Post,Body,Param,Query,Req,Res,Inject } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import type { Request,Response } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { Platform } from './platform.js';
import { SearchConsole } from './search-console.js';
import { publicUrlSchema, idempotencyKeySchema } from '../../../packages/contracts/src/index.js';
@ApiTags('Google Search Console')
@Controller('api/v1')
export class SearchConsoleController {
 constructor(@Inject(Platform) readonly platform:Platform){}
 @Get('projects/:id/search-console')async status(@Req()req:Request,@Param('id')id:string){return new SearchConsole(this.platform).status(await this.platform.identity(req),id);}
 @Post('projects/:id/search-console/connect')async connect(@Req()req:Request,@Res({passthrough:true})res:Response,@Param('id')id:string){const user=await this.platform.identity(req),session=await this.platform.auth().api.getSession({headers:fromNodeHeaders(req.headers)});return new SearchConsole(this.platform).begin(user,id,session!.session.id,res.locals.externalOrigin);}
 @Get('integrations/google/callback')async callback(@Req()req:Request,@Res()res:Response,@Query()raw:unknown){const input=z.object({state:z.string().min(32).max(512),code:z.string().max(10000).optional(),error:z.string().max(200).optional()}).parse(raw);const user=await this.platform.identity(req),session=await this.platform.auth().api.getSession({headers:fromNodeHeaders(req.headers)});const outcome=await new SearchConsole(this.platform).callback(user,session!.session.id,input);res.redirect(303,`/app/audit/projects/${encodeURIComponent(outcome.projectId)}/search-console?google=${outcome.status}`);}
 @Get('projects/:id/search-console/properties')async properties(@Req()req:Request,@Param('id')id:string){return new SearchConsole(this.platform).properties(await this.platform.identity(req),id);}
 @Post('projects/:id/search-console/property')async property(@Req()req:Request,@Param('id')id:string,@Body()raw:unknown){const {property}=z.object({property:z.string().min(1).max(2048)}).strict().parse(raw);return new SearchConsole(this.platform).bind(await this.platform.identity(req),id,property);}
 @Post('projects/:id/search-console/analytics')async analytics(@Req()req:Request,@Param('id')id:string,@Body()raw:unknown){return new SearchConsole(this.platform).analytics(await this.platform.identity(req),id,raw);}
 @Post('projects/:id/search-console/sitemaps')async sitemaps(@Req()req:Request,@Param('id')id:string,@Body()raw:unknown){const {idempotencyKey}=z.object({idempotencyKey:idempotencyKeySchema}).strict().parse(raw??{});return new SearchConsole(this.platform).sitemaps(await this.platform.identity(req),id,idempotencyKey);}
 @Post('projects/:id/search-console/inspect')async inspect(@Req()req:Request,@Param('id')id:string,@Body()raw:unknown){const {url,idempotencyKey}=z.object({url:publicUrlSchema,idempotencyKey:idempotencyKeySchema}).strict().parse(raw);return new SearchConsole(this.platform).inspect(await this.platform.identity(req),id,url,idempotencyKey);}
 @Get('projects/:id/search-console/reports')async reports(@Req()req:Request,@Param('id')id:string,@Query()raw:unknown){return new SearchConsole(this.platform).reports(await this.platform.identity(req),id,raw);}
 @Post('projects/:id/search-console/disconnect')async disconnect(@Req()req:Request,@Param('id')id:string){return new SearchConsole(this.platform).disconnect(await this.platform.identity(req),id);}
}
