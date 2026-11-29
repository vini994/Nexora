import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser, RequirePermissions, TenantScoped } from '@nexora/auth';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import { CreateUploadUrlDto, ListDocumentsQueryDto } from './documents.dto';
import { DocumentsService } from './documents.service';

@ApiTags('Documents & Storage')
@ApiBearerAuth()
@Controller({ path: 'documents', version: '1' })
export class DocumentsController {
  constructor(private readonly documentsService: DocumentsService) {}

  @Post('upload-url')
  @TenantScoped()
  @RequirePermissions('document.upload')
  @ApiOperation({ summary: 'Authorize upload and generate presigned S3 upload URL' })
  async createUploadUrl(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: CreateUploadUrlDto,
  ) {
    return this.documentsService.createUploadUrl(actor, tenant, dto);
  }

  @Post(':id/confirm')
  @TenantScoped()
  @RequirePermissions('document.upload')
  @ApiOperation({ summary: 'Confirm upload after client transfers binary to object storage' })
  async confirmUpload(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.documentsService.confirmUpload(actor, tenant, id);
  }

  @Get()
  @TenantScoped()
  @RequirePermissions('document.read')
  @ApiOperation({ summary: 'List documents with cursor pagination and status/project filters' })
  async list(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Query() query: ListDocumentsQueryDto,
  ) {
    return this.documentsService.list(actor, tenant, query);
  }

  @Get(':id')
  @TenantScoped()
  @RequirePermissions('document.read')
  @ApiOperation({ summary: 'Get document details by ID' })
  async getById(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.documentsService.getById(actor, tenant, id);
  }

  @Get(':id/download-url')
  @TenantScoped()
  @RequirePermissions('document.read')
  @ApiOperation({ summary: 'Generate secure time-limited presigned download URL' })
  async getDownloadUrl(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.documentsService.getDownloadUrl(actor, tenant, id);
  }

  @Delete(':id')
  @TenantScoped()
  @RequirePermissions('document.delete')
  @ApiOperation({ summary: 'Soft delete a document' })
  async delete(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.documentsService.delete(actor, tenant, id);
  }

  @Get(':id/chunks')
  @TenantScoped()
  @RequirePermissions('document.read')
  @ApiOperation({ summary: 'Get indexed text chunks for an ingested document' })
  async getChunks(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.documentsService.getChunks(actor, tenant, id);
  }
}
