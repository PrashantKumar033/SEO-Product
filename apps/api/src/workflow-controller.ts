import { Controller,Get,Post,Body,Param,Query,Req,Res,Inject } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request,Response } from 'express';
import { z } from 'zod';
import { Platform } from './platform.js';
import { Workflows } from './workflows.js';
import { contentSelection } from '../../../packages/seo-engine/src/source-content.js';
@ApiTags('Page tools')
@Controller('api/v1/projects/:projectId/tools')
export class WorkflowController {
 constructor(@Inject(Platform) readonly platform:Platform){}
 @Get('setup')async setup(@Req()req:Request,@Param('projectId')id:string){return new Workflows(this.platform).setup(await this.platform.identity(req),id);}
 @Get('runs')async list(@Req()req:Request,@Param('projectId')id:string,@Query()query:unknown){return new Workflows(this.platform).list(await this.platform.identity(req),id,query);}
 @Post('runs')async create(@Req()req:Request,@Param('projectId')id:string,@Body()body:unknown){return new Workflows(this.platform).create(await this.platform.identity(req),id,body);}
 @Get('runs/:runId')async get(@Req()req:Request,@Param('projectId')id:string,@Param('runId')runId:string){return new Workflows(this.platform).get(await this.platform.identity(req),id,runId);}
 @Post('runs/:runId/cancel')async cancel(@Req()req:Request,@Param('projectId')id:string,@Param('runId')runId:string){return new Workflows(this.platform).cancel(await this.platform.identity(req),id,runId);}
 @Post('runs/:runId/review')async review(@Req()req:Request,@Param('projectId')id:string,@Param('runId')runId:string,@Body()raw:unknown){const data=z.union([contentSelection,z.object({reviewed:z.literal(true)}).strict()]).parse(raw);return new Workflows(this.platform).review(await this.platform.identity(req),id,runId,data);}
 @Get('runs/:runId/preview')async preview(@Req()req:Request,@Param('projectId')id:string,@Param('runId')runId:string){const output=await new Workflows(this.platform).export(await this.platform.identity(req),id,runId,'html');return {html:output.body};}
 @Get('runs/:runId/export')async export(@Req()req:Request,@Res()res:Response,@Param('projectId')id:string,@Param('runId')runId:string,@Query('format')format='json'){const output=await new Workflows(this.platform).export(await this.platform.identity(req),id,runId,z.enum(['json','html','md']).parse(format));res.setHeader('Content-Disposition',`attachment; filename="tool-report-${runId.replace(/[^a-zA-Z0-9-]/g,'')}.${output.extension}"`);res.setHeader('Content-Security-Policy',"default-src 'none'");res.type(output.type).send(output.body);}
}
