import { expect, type APIRequestContext } from '@playwright/test';
import type { PageResult, ResultEnvelope, SolidApiClient } from './api-client';

/**
 * `ext-mall` 双端强类型接口客户端：
 * 覆盖 `/admin/ext/mall/**` 全量 28 个运营接口与 `/app/mall/**` 全量 28 个 C 端接口，
 * 全量雪花 ID 与 `tenantId` 均保持十进制字符串，C 端令牌统一经裸 `satoken-app` 头透传。
 *
 * @author Ateng
 * @since 2026-12-25
 */

export type MallBinaryFlag = 0 | 1;
export type MallBinaryStatus = 0 | 1;
export type MallMediaFolder = 'banner' | 'category' | 'product' | 'sku';
export type MallBannerLinkType = 'PRODUCT' | 'CATEGORY' | 'NONE';
export type MallSaleStatus = 'DRAFT' | 'ON_SALE' | 'OFF_SALE';
export type MallSpecMode = 'SINGLE' | 'MULTI';
export type MallStockAdjustMode = 'SET' | 'INCREASE' | 'DECREASE';
export type MallDetailBlockType = 'TEXT' | 'IMAGE';
export type MallProductSort = 'DEFAULT' | 'SALES_DESC' | 'PRICE_ASC' | 'PRICE_DESC';
export type MallOrderSource = 'CART' | 'DIRECT_BUY';
export type MallOrderStatus =
  | 'PENDING_PAY'
  | 'PENDING_SHIP'
  | 'SHIPPED'
  | 'COMPLETED'
  | 'CLOSED';
export type MallOrderAfterSaleStatus = 'NONE' | 'IN_PROGRESS' | 'REFUNDED';
export type MallAfterSaleType = 'REFUND_ONLY' | 'RETURN_REFUND';
export type MallAfterSaleStatus =
  | 'APPLIED'
  | 'APPROVED'
  | 'REJECTED'
  | 'REFUNDING'
  | 'REFUNDED'
  | 'CANCELED';
export type MallPayChannelType = 'WECHAT_PAY' | 'MOCK' | 'ALIPAY';
export type MallPayTradeScene = 'JSAPI' | 'H5' | 'NATIVE' | 'APP' | 'PC_PAGE';
export type DecimalString = string | number;

export interface MallMediaUploadVO {
  objectKey: string;
  url: string;
}

export interface MallBannerVO {
  id: string;
  title: string;
  imageKey: string;
  imageUrl: string;
  linkType: MallBannerLinkType | string;
  linkTarget?: string | null;
  sort: number;
  status: MallBinaryStatus;
  createTime: string;
  updateTime: string;
}

export interface MallBannerSaveInput {
  title: string;
  imageUrl: string;
  linkType: MallBannerLinkType;
  linkTarget?: string | null;
  sort?: number;
  status?: MallBinaryStatus;
}

export interface MallCategoryTreeVO {
  id: string;
  parentId: string;
  categoryName: string;
  iconKey?: string | null;
  iconUrl?: string | null;
  sort: number;
  status: MallBinaryStatus;
  children: MallCategoryTreeVO[];
}

export interface MallCategorySaveInput {
  parentId?: string | null;
  categoryName: string;
  iconUrl?: string | null;
  sort?: number;
  status?: MallBinaryStatus;
}

export interface MallSpecGroupDTO {
  name: string;
  values: string[];
}

export interface MallSpecValueDTO {
  name: string;
  value: string;
}

export interface MallDetailBlockDTO {
  type: MallDetailBlockType;
  content?: string | null;
  imageUrl?: string | null;
  caption?: string | null;
}

export interface MallDetailBlockVO {
  type: MallDetailBlockType | string;
  content?: string | null;
  imageKey?: string | null;
  imageUrl?: string | null;
  caption?: string | null;
}

export interface MallSkuVO {
  id: string;
  spuId: string;
  skuCode: string;
  specLabel: string;
  specValues: MallSpecValueDTO[];
  price: DecimalString;
  marketPrice?: DecimalString | null;
  stock: number;
  soldCount: number;
  imageKey?: string | null;
  imageUrl?: string | null;
  status: MallBinaryStatus;
}

export interface MallSkuSaveItemDTO {
  id?: string;
  skuCode?: string | null;
  specLabel?: string | null;
  specValues?: MallSpecValueDTO[];
  price: DecimalString;
  marketPrice?: DecimalString | null;
  stock?: number;
  imageUrl?: string | null;
  status?: MallBinaryStatus;
}

export interface MallProductPageItemVO {
  id: string;
  spuCode: string;
  spuName: string;
  subtitle?: string | null;
  categoryId: string;
  categoryName: string;
  specMode: MallSpecMode | string;
  coverKey: string;
  coverUrl: string;
  minPrice: DecimalString;
  maxPrice: DecimalString;
  totalStock: number;
  salesCount: number;
  isRecommended: MallBinaryFlag;
  saleStatus: MallSaleStatus | string;
  sort: number;
  createTime: string;
  updateTime: string;
}

export interface MallProductDetailVO {
  id: string;
  spuCode: string;
  spuName: string;
  subtitle?: string | null;
  categoryId: string;
  categoryName: string;
  specMode: MallSpecMode | string;
  specSchema: MallSpecGroupDTO[];
  coverKey: string;
  coverUrl: string;
  sliderImageKeys: string[];
  sliderImages: string[];
  detailBlocks: MallDetailBlockVO[];
  minPrice: DecimalString;
  maxPrice: DecimalString;
  salesCount: number;
  isRecommended: MallBinaryFlag;
  saleStatus: MallSaleStatus | string;
  sort: number;
  skus: MallSkuVO[];
  createTime: string;
  updateTime: string;
}

export interface MallProductSaveInput {
  spuCode?: string | null;
  spuName: string;
  subtitle?: string | null;
  categoryId: string;
  specMode: MallSpecMode;
  specSchema?: MallSpecGroupDTO[];
  coverUrl: string;
  sliderImages?: string[];
  detailBlocks?: MallDetailBlockDTO[];
  isRecommended?: MallBinaryFlag;
  saleStatus?: MallSaleStatus;
  sort?: number;
  skus: MallSkuSaveItemDTO[];
}

export interface MallOrderItemVO {
  id: string;
  spuId: string;
  skuId: string;
  spuName: string;
  specLabel: string;
  imageKey?: string | null;
  imageUrl: string;
  unitPrice: DecimalString;
  qty: number;
  subtotal: DecimalString;
}

export interface MallOrderAfterSaleSummaryVO {
  id: string;
  afterSaleNo: string;
  afterSaleType: MallAfterSaleType | string;
  status: MallAfterSaleStatus | string;
  refundAmount: DecimalString;
  createTime: string;
}

export interface MallOrderAdminPageItemVO {
  id: string;
  orderNo: string;
  memberId: string;
  memberNo?: string | null;
  memberNickname?: string | null;
  status: MallOrderStatus | string;
  afterSaleStatus: MallOrderAfterSaleStatus | string;
  goodsAmount: DecimalString;
  freightAmount: DecimalString;
  payAmount: DecimalString;
  receiverName: string;
  receiverPhone?: string | null;
  payOrderNo?: string | null;
  payChannel?: string | null;
  payTime?: string | null;
  payAnomaly: MallBinaryFlag;
  expireTime?: string | null;
  shipCompany?: string | null;
  shipNo?: string | null;
  shipTime?: string | null;
  receiveTime?: string | null;
  closeTime?: string | null;
  closeReason?: string | null;
  merchantRemark?: string | null;
  itemCount: number;
  firstItemName?: string | null;
  firstItemImageUrl?: string | null;
  createTime: string;
}

export interface MallOrderAdminDetailVO {
  id: string;
  orderNo: string;
  memberId: string;
  status: MallOrderStatus | string;
  afterSaleStatus: MallOrderAfterSaleStatus | string;
  goodsAmount: DecimalString;
  freightAmount: DecimalString;
  payAmount: DecimalString;
  receiverName: string;
  receiverPhone?: string | null;
  receiverRegion: string;
  receiverAddress: string;
  buyerRemark?: string | null;
  merchantRemark?: string | null;
  payOrderNo?: string | null;
  payChannel?: string | null;
  payTime?: string | null;
  payAnomaly: MallBinaryFlag;
  expireTime?: string | null;
  shipCompany?: string | null;
  shipNo?: string | null;
  shipTime?: string | null;
  receiveTime?: string | null;
  closeTime?: string | null;
  closeReason?: string | null;
  items: MallOrderItemVO[];
  afterSales: MallOrderAfterSaleSummaryVO[];
  createTime: string;
  updateTime?: string | null;
}

export interface MallAfterSaleAdminPageItemVO {
  id: string;
  afterSaleNo: string;
  orderId: string;
  orderNo: string;
  memberId: string;
  memberNo?: string | null;
  memberNickname?: string | null;
  afterSaleType: MallAfterSaleType | string;
  status: MallAfterSaleStatus | string;
  refundAmount: DecimalString;
  reason: string;
  returnCompany?: string | null;
  returnNo?: string | null;
  payRefundNo?: string | null;
  retrySeq: number;
  refundFailReason?: string | null;
  auditTime?: string | null;
  refundTime?: string | null;
  createTime: string;
}

export interface MallAfterSaleAdminDetailVO {
  id: string;
  afterSaleNo: string;
  orderId: string;
  orderNo: string;
  memberId: string;
  afterSaleType: MallAfterSaleType | string;
  status: MallAfterSaleStatus | string;
  refundAmount: DecimalString;
  reason: string;
  description?: string | null;
  evidenceKeys: string[];
  evidenceUrls: string[];
  returnInstructions?: string | null;
  returnCompany?: string | null;
  returnNo?: string | null;
  auditRemark?: string | null;
  auditTime?: string | null;
  payRefundNo?: string | null;
  outRefundBizNo?: string | null;
  retrySeq: number;
  refundFailReason?: string | null;
  refundTime?: string | null;
  orderStatus?: MallOrderStatus | string | null;
  receiverName?: string | null;
  receiverPhone?: string | null;
  receiverRegion?: string | null;
  receiverAddress?: string | null;
  payOrderNo?: string | null;
  payChannel?: string | null;
  payTime?: string | null;
  shipCompany?: string | null;
  shipNo?: string | null;
  shipTime?: string | null;
  receiveTime?: string | null;
  items: MallOrderItemVO[];
  createTime: string;
  updateTime?: string | null;
}

export interface MallPublicBannerVO {
  id: string;
  title: string;
  imageUrl: string;
  linkType: MallBannerLinkType | string;
  linkTarget?: string | null;
  sort: number;
}

export interface MallPublicCategoryTreeVO {
  id: string;
  parentId: string;
  categoryName: string;
  iconUrl?: string | null;
  sort: number;
  children: MallPublicCategoryTreeVO[];
}

export interface MallPublicProductCardVO {
  id: string;
  spuCode: string;
  spuName: string;
  subtitle?: string | null;
  categoryId: string;
  coverUrl: string;
  minPrice: DecimalString;
  maxPrice: DecimalString;
  salesCount: number;
  isRecommended: number;
}

export interface MallPublicHomeVO {
  banners: MallPublicBannerVO[];
  featuredCategories: MallPublicCategoryTreeVO[];
  recommendedProducts: MallPublicProductCardVO[];
}

export interface MallPublicSkuVO {
  id: string;
  skuCode: string;
  specLabel: string;
  specValues: MallSpecValueDTO[];
  price: DecimalString;
  marketPrice?: DecimalString | null;
  stock: number;
  soldCount: number;
  imageUrl?: string | null;
  status: number;
}

export interface MallPublicProductDetailVO {
  id: string;
  spuCode: string;
  spuName: string;
  subtitle?: string | null;
  categoryId: string;
  specMode: MallSpecMode | string;
  specSchema: MallSpecGroupDTO[];
  coverUrl: string;
  sliderImages: string[];
  detailBlocks: MallDetailBlockVO[];
  minPrice: DecimalString;
  maxPrice: DecimalString;
  totalStock: number;
  salesCount: number;
  skus: MallPublicSkuVO[];
}

export interface MallCartItemVO {
  id: string;
  spuId: string;
  skuId: string;
  spuName: string;
  specLabel: string;
  imageUrl: string;
  price: DecimalString;
  marketPrice?: DecimalString | null;
  stock: number;
  qty: number;
  selected: 0 | 1;
  subtotal: DecimalString;
  invalid: boolean;
  invalidReason?: string | null;
}

export interface MallCartVO {
  items: MallCartItemVO[];
  selectedAmount: DecimalString;
  selectedQty: number;
  totalQty: number;
  allSelected: boolean;
}

export interface MallAddressVO {
  id: string;
  receiverName: string;
  receiverPhone: string;
  provinceName: string;
  provinceCode?: string | null;
  cityName: string;
  cityCode?: string | null;
  districtName: string;
  districtCode?: string | null;
  detailAddress: string;
  isDefault: 0 | 1;
}

export interface MallAddressSaveInput {
  receiverName: string;
  receiverPhone: string;
  provinceName: string;
  provinceCode?: string;
  cityName: string;
  cityCode?: string;
  districtName: string;
  districtCode?: string;
  detailAddress: string;
  isDefault?: 0 | 1;
}

export interface MallOrderPreviewInput {
  source: MallOrderSource;
  skuId?: string;
  qty?: number;
}

export interface MallOrderPreviewVO {
  source: MallOrderSource | string;
  items: MallOrderItemVO[];
  goodsAmount: DecimalString;
  freightAmount: DecimalString;
  payAmount: DecimalString;
  totalQty: number;
  payAvailable: boolean;
  mockPayEnabled: boolean;
  availablePayChannels?: Array<MallPayChannelType | string>;
}

export interface MallOrderCreateInput {
  source: MallOrderSource;
  skuId?: string;
  qty?: number;
  addressId: string;
  expectedPayAmount?: DecimalString;
  clientOrderToken?: string;
  buyerRemark?: string;
}

export interface MallOrderVO {
  id: string;
  orderNo: string;
  status: MallOrderStatus | string;
  afterSaleStatus: MallOrderAfterSaleStatus | string;
  goodsAmount: DecimalString;
  freightAmount: DecimalString;
  payAmount: DecimalString;
  receiverName: string;
  receiverPhone: string;
  receiverRegion: string;
  receiverAddress: string;
  buyerRemark?: string | null;
  payOrderNo?: string | null;
  payChannel?: string | null;
  payTime?: string | null;
  expireTime: string;
  shipCompany?: string | null;
  shipNo?: string | null;
  shipTime?: string | null;
  receiveTime?: string | null;
  closeTime?: string | null;
  closeReason?: string | null;
  createTime: string;
  payAvailable: boolean;
  mockPayEnabled: boolean;
  availablePayChannels?: Array<MallPayChannelType | string>;
  items: MallOrderItemVO[];
  latestAfterSale?: MallOrderAfterSaleSummaryVO | null;
}

export interface MallPayUnifiedOrderResult {
  available: boolean;
  payOrderNo?: string | null;
  channel?: MallPayChannelType | null;
  tradeScene?: MallPayTradeScene | null;
  merchantCode?: string | null;
  status?: string | null;
  amount?: DecimalString | null;
  qrCode?: string | null;
  payUrl?: string | null;
  formHtml?: string | null;
  orderString?: string | null;
  prepayId?: string | null;
  jsapiParamsJson?: string | null;
  appParamsJson?: string | null;
  expireTime?: string | null;
}

export interface MallMockPayResultVO {
  orderNo: string;
  payOrderNo?: string | null;
  confirmed: boolean;
  orderStatus: MallOrderStatus | string;
  payStatus?: string | null;
  message?: string | null;
}

export interface MallAfterSaleApplyInput {
  orderNo: string;
  afterSaleType: MallAfterSaleType;
  reason: string;
  description?: string;
  evidenceKeys?: string[];
}

export interface MallAfterSaleVO {
  id: string;
  afterSaleNo: string;
  orderId: string;
  orderNo: string;
  afterSaleType: MallAfterSaleType | string;
  status: MallAfterSaleStatus | string;
  refundAmount: DecimalString;
  reason: string;
  description?: string | null;
  evidenceKeys: string[];
  evidenceUrls: string[];
  returnInstructions?: string | null;
  returnCompany?: string | null;
  returnNo?: string | null;
  auditRemark?: string | null;
  auditTime?: string | null;
  payRefundNo?: string | null;
  refundFailReason?: string | null;
  refundTime?: string | null;
  createTime: string;
  updateTime?: string | null;
  items: MallOrderItemVO[];
}

const ADMIN_MALL_BASE = '/admin/ext/mall';
const APP_TIMEOUT_MS = 45_000;

/**
 * `/admin/ext/mall/**` 运营管理接口客户端（共 28 个端点）。
 */
export class ExtMallAdminApiClient {
  private readonly api: SolidApiClient;

  constructor(api: SolidApiClient) {
    this.api = api;
  }

  async uploadPublicMedia(
    folder: MallMediaFolder,
    buffer: Buffer,
    filename = `e2e-${folder}.png`,
    mimeType = 'image/png',
  ): Promise<MallMediaUploadVO> {
    return this.api.call<MallMediaUploadVO>('POST', `${ADMIN_MALL_BASE}/media/upload`, {
      multipart: {
        folder,
        file: { name: filename, mimeType, buffer },
      },
    });
  }

  // ==================== 首页轮播 (/banners) ====================

  async pageBanners(
    params: { current?: number; size?: number; title?: string; linkType?: string; status?: number } = {},
  ): Promise<PageResult<MallBannerVO>> {
    return this.api.call<PageResult<MallBannerVO>>('GET', `${ADMIN_MALL_BASE}/banners/page`, {
      params: { current: 1, size: 20, ...params },
    });
  }

  async createBanner(input: MallBannerSaveInput): Promise<MallBannerVO> {
    return this.api.call<MallBannerVO>('POST', `${ADMIN_MALL_BASE}/banners`, { data: input });
  }

  async updateBanner(id: string, input: MallBannerSaveInput): Promise<MallBannerVO> {
    return this.api.call<MallBannerVO>(
      'PUT',
      `${ADMIN_MALL_BASE}/banners/${encodeURIComponent(id)}`,
      { data: input },
    );
  }

  async updateBannerStatus(id: string, status: MallBinaryStatus): Promise<MallBannerVO> {
    return this.api.call<MallBannerVO>(
      'PUT',
      `${ADMIN_MALL_BASE}/banners/${encodeURIComponent(id)}/status`,
      { data: { status } },
    );
  }

  async deleteBanner(id: string): Promise<void> {
    await this.api.call<void>('DELETE', `${ADMIN_MALL_BASE}/banners/${encodeURIComponent(id)}`);
  }

  // ==================== 两级商品分类 (/categories) ====================

  async listCategoryTree(status?: MallBinaryStatus): Promise<MallCategoryTreeVO[]> {
    return this.api.call<MallCategoryTreeVO[]>('GET', `${ADMIN_MALL_BASE}/categories/tree`, {
      params: status !== undefined ? { status } : undefined,
    });
  }

  async createCategory(input: MallCategorySaveInput): Promise<MallCategoryTreeVO> {
    return this.api.call<MallCategoryTreeVO>('POST', `${ADMIN_MALL_BASE}/categories`, {
      data: input,
    });
  }

  async updateCategory(id: string, input: MallCategorySaveInput): Promise<MallCategoryTreeVO> {
    return this.api.call<MallCategoryTreeVO>(
      'PUT',
      `${ADMIN_MALL_BASE}/categories/${encodeURIComponent(id)}`,
      { data: input },
    );
  }

  async updateCategoryStatus(id: string, status: MallBinaryStatus): Promise<MallCategoryTreeVO> {
    return this.api.call<MallCategoryTreeVO>(
      'PUT',
      `${ADMIN_MALL_BASE}/categories/${encodeURIComponent(id)}/status`,
      { data: { status } },
    );
  }

  async deleteCategory(id: string): Promise<void> {
    await this.api.call<void>('DELETE', `${ADMIN_MALL_BASE}/categories/${encodeURIComponent(id)}`);
  }

  // ==================== 商品 SPU/SKU (/products) ====================

  async pageProducts(
    params: {
      current?: number;
      size?: number;
      keyword?: string;
      categoryId?: string;
      saleStatus?: MallSaleStatus;
      isRecommended?: MallBinaryFlag;
    } = {},
  ): Promise<PageResult<MallProductPageItemVO>> {
    return this.api.call<PageResult<MallProductPageItemVO>>(
      'GET',
      `${ADMIN_MALL_BASE}/products/page`,
      { params: { current: 1, size: 20, ...params } },
    );
  }

  async getProductDetail(id: string): Promise<MallProductDetailVO> {
    return this.api.call<MallProductDetailVO>(
      'GET',
      `${ADMIN_MALL_BASE}/products/${encodeURIComponent(id)}`,
    );
  }

  async createProduct(input: MallProductSaveInput): Promise<MallProductDetailVO> {
    return this.api.call<MallProductDetailVO>('POST', `${ADMIN_MALL_BASE}/products`, {
      data: input,
    });
  }

  async createProductExpectError(
    input: MallProductSaveInput,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.api.callExpectBizError('POST', `${ADMIN_MALL_BASE}/products`, expectedCodes, {
      data: input,
    });
  }

  async updateProduct(id: string, input: MallProductSaveInput): Promise<MallProductDetailVO> {
    return this.api.call<MallProductDetailVO>(
      'PUT',
      `${ADMIN_MALL_BASE}/products/${encodeURIComponent(id)}`,
      { data: input },
    );
  }

  async updateProductStatus(id: string, saleStatus: MallSaleStatus): Promise<MallProductDetailVO> {
    return this.api.call<MallProductDetailVO>(
      'PUT',
      `${ADMIN_MALL_BASE}/products/${encodeURIComponent(id)}/status`,
      { data: { saleStatus } },
    );
  }

  async adjustSkuStock(
    spuId: string,
    skuId: string,
    input: { mode: MallStockAdjustMode; quantity: number },
  ): Promise<MallSkuVO> {
    return this.api.call<MallSkuVO>(
      'PUT',
      `${ADMIN_MALL_BASE}/products/${encodeURIComponent(spuId)}/skus/${encodeURIComponent(skuId)}/stock`,
      { data: input },
    );
  }

  async deleteProduct(id: string): Promise<void> {
    await this.api.call<void>('DELETE', `${ADMIN_MALL_BASE}/products/${encodeURIComponent(id)}`);
  }

  // ==================== 订单履约 (/orders) ====================

  async pageOrders(
    params: {
      current?: number;
      size?: number;
      orderNo?: string;
      status?: MallOrderStatus;
      afterSaleStatus?: MallOrderAfterSaleStatus;
      receiverPhone?: string;
    } = {},
  ): Promise<PageResult<MallOrderAdminPageItemVO>> {
    return this.api.call<PageResult<MallOrderAdminPageItemVO>>(
      'GET',
      `${ADMIN_MALL_BASE}/orders/page`,
      { params: { current: 1, size: 20, ...params } },
    );
  }

  async getOrderDetail(id: string): Promise<MallOrderAdminDetailVO> {
    return this.api.call<MallOrderAdminDetailVO>(
      'GET',
      `${ADMIN_MALL_BASE}/orders/${encodeURIComponent(id)}`,
    );
  }

  async shipOrder(
    id: string,
    input: { shipCompany: string; shipNo: string },
  ): Promise<MallOrderAdminDetailVO> {
    return this.api.call<MallOrderAdminDetailVO>(
      'POST',
      `${ADMIN_MALL_BASE}/orders/${encodeURIComponent(id)}/ship`,
      { data: input },
    );
  }

  async shipOrderExpectError(
    id: string,
    input: { shipCompany: string; shipNo: string },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.api.callExpectBizError(
      'POST',
      `${ADMIN_MALL_BASE}/orders/${encodeURIComponent(id)}/ship`,
      expectedCodes,
      { data: input },
    );
  }

  async updateOrderLogistics(
    id: string,
    input: { shipCompany: string; shipNo: string },
  ): Promise<MallOrderAdminDetailVO> {
    return this.api.call<MallOrderAdminDetailVO>(
      'PUT',
      `${ADMIN_MALL_BASE}/orders/${encodeURIComponent(id)}/logistics`,
      { data: input },
    );
  }

  async updateOrderRemark(id: string, merchantRemark: string): Promise<MallOrderAdminDetailVO> {
    return this.api.call<MallOrderAdminDetailVO>(
      'PUT',
      `${ADMIN_MALL_BASE}/orders/${encodeURIComponent(id)}/remark`,
      { data: { merchantRemark } },
    );
  }

  // ==================== 整单售后 (/after-sales) ====================

  async pageAfterSales(
    params: {
      current?: number;
      size?: number;
      afterSaleNo?: string;
      orderNo?: string;
      afterSaleType?: MallAfterSaleType;
      status?: MallAfterSaleStatus;
    } = {},
  ): Promise<PageResult<MallAfterSaleAdminPageItemVO>> {
    return this.api.call<PageResult<MallAfterSaleAdminPageItemVO>>(
      'GET',
      `${ADMIN_MALL_BASE}/after-sales/page`,
      { params: { current: 1, size: 20, ...params } },
    );
  }

  async getAfterSaleDetail(id: string): Promise<MallAfterSaleAdminDetailVO> {
    return this.api.call<MallAfterSaleAdminDetailVO>(
      'GET',
      `${ADMIN_MALL_BASE}/after-sales/${encodeURIComponent(id)}`,
    );
  }

  async auditAfterSale(
    id: string,
    input: { approved: boolean; auditRemark?: string | null; returnInstructions?: string | null },
  ): Promise<MallAfterSaleAdminDetailVO> {
    return this.api.call<MallAfterSaleAdminDetailVO>(
      'POST',
      `${ADMIN_MALL_BASE}/after-sales/${encodeURIComponent(id)}/audit`,
      { data: input },
    );
  }

  async confirmAfterSaleReceive(id: string): Promise<MallAfterSaleAdminDetailVO> {
    return this.api.call<MallAfterSaleAdminDetailVO>(
      'POST',
      `${ADMIN_MALL_BASE}/after-sales/${encodeURIComponent(id)}/confirm-receive`,
    );
  }

  async syncAfterSaleRefund(id: string): Promise<MallAfterSaleAdminDetailVO> {
    return this.api.call<MallAfterSaleAdminDetailVO>(
      'POST',
      `${ADMIN_MALL_BASE}/after-sales/${encodeURIComponent(id)}/sync-refund`,
    );
  }
}

/**
 * C 端 `/app/mall/**` 强类型接口客户端（裸 `satoken-app` 头，禁加 `Bearer` 前缀）。
 */
export class ExtMallAppApiClient {
  private readonly request: APIRequestContext;
  private readonly baseUrl: string;
  private readonly appToken: string;
  private readonly tenantId: string;
  private readonly mpAppId: string;

  constructor(
    request: APIRequestContext,
    baseUrl: string,
    options: { appToken?: string; tenantId?: string; mpAppId?: string } = {},
  ) {
    this.request = request;
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.appToken = options.appToken ?? '';
    this.tenantId = options.tenantId ?? '';
    this.mpAppId = options.mpAppId ?? '';
  }

  withSession(appToken: string): ExtMallAppApiClient {
    return new ExtMallAppApiClient(this.request, this.baseUrl, {
      appToken,
      tenantId: this.tenantId,
      mpAppId: this.mpAppId,
    });
  }

  withTenant(tenantId: string): ExtMallAppApiClient {
    return new ExtMallAppApiClient(this.request, this.baseUrl, {
      appToken: this.appToken,
      tenantId,
      mpAppId: this.mpAppId,
    });
  }

  withMpAppId(mpAppId: string): ExtMallAppApiClient {
    return new ExtMallAppApiClient(this.request, this.baseUrl, {
      appToken: this.appToken,
      tenantId: this.tenantId,
      mpAppId,
    });
  }

  private buildHeaders(extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = { ...extra };
    if (this.tenantId) {
      headers['X-Tenant-Id'] = this.tenantId;
    }
    if (this.mpAppId) {
      headers['X-Mp-App-Id'] = this.mpAppId;
    }
    if (this.appToken) {
      headers['satoken-app'] = this.appToken;
    }
    return headers;
  }

  private buildUrl(endpoint: string, params?: Record<string, string | number | undefined>): string {
    const cleanPath = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    const url = new URL(`${this.baseUrl}${cleanPath}`);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== '') {
          url.searchParams.set(k, String(v));
        }
      }
    }
    return url.toString();
  }

  async fetchRaw(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    endpoint: string,
    options: {
      params?: Record<string, string | number | undefined>;
      data?: unknown;
      multipart?: Parameters<APIRequestContext['fetch']>[1] extends infer O
        ? O extends { multipart?: infer M }
          ? M
          : never
        : never;
      headers?: Record<string, string>;
    } = {},
  ) {
    return this.request.fetch(this.buildUrl(endpoint, options.params), {
      method,
      headers: this.buildHeaders(options.headers),
      data: options.data,
      multipart: options.multipart,
      timeout: APP_TIMEOUT_MS,
    });
  }

  private async call<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    endpoint: string,
    options: Parameters<ExtMallAppApiClient['fetchRaw']>[2] = {},
  ): Promise<T> {
    const resp = await this.fetchRaw(method, endpoint, options);
    const status = resp.status();
    const raw = await resp.text();
    const envelope = JSON.parse(raw) as ResultEnvelope<T>;
    expect(status, `${method} ${endpoint} 预期 HTTP 200，实际 ${status}`).toBe(200);
    expect(
      envelope.code,
      `${method} ${endpoint} 预期 code=200，实际 ${envelope.code}: ${envelope.msg}`,
    ).toBe(200);
    return envelope.data;
  }

  async callExpectBizError<T = unknown>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    endpoint: string,
    expectedCodes: number[],
    options: Parameters<ExtMallAppApiClient['fetchRaw']>[2] = {},
  ): Promise<ResultEnvelope<T>> {
    const resp = await this.fetchRaw(method, endpoint, options);
    const status = resp.status();
    const raw = await resp.text();
    let envelope: ResultEnvelope<T>;
    try {
      envelope = JSON.parse(raw) as ResultEnvelope<T>;
    } catch {
      throw new Error(`${method} ${endpoint} 返回非 JSON (HTTP ${status}): ${raw.slice(0, 200)}`);
    }
    expect([200, 400, 401, 403, 404, ...expectedCodes]).toContain(status);
    expect(
      expectedCodes,
      `${method} ${endpoint} 预期业务码 [${expectedCodes.join(', ')}]，实际 code=${envelope.code}, msg=${envelope.msg}`,
    ).toContain(envelope.code);
    return envelope;
  }

  // ==================== 公开浏览 (/public) ====================

  async getHome(): Promise<MallPublicHomeVO> {
    return this.call<MallPublicHomeVO>('GET', '/app/mall/public/home');
  }

  async getHomeExpectError(expectedCodes: number[]): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError('GET', '/app/mall/public/home', expectedCodes);
  }

  async getCategoryTree(): Promise<MallPublicCategoryTreeVO[]> {
    return this.call<MallPublicCategoryTreeVO[]>('GET', '/app/mall/public/categories/tree');
  }

  async pageProducts(
    params: {
      current?: number;
      size?: number;
      keyword?: string;
      categoryId?: string;
      sort?: MallProductSort;
    } = {},
  ): Promise<PageResult<MallPublicProductCardVO>> {
    return this.call<PageResult<MallPublicProductCardVO>>(
      'GET',
      '/app/mall/public/products/page',
      { params: { current: 1, size: 10, ...params } },
    );
  }

  async getProductDetail(id: string): Promise<MallPublicProductDetailVO> {
    return this.call<MallPublicProductDetailVO>(
      'GET',
      `/app/mall/public/products/${encodeURIComponent(id)}`,
    );
  }

  async listProductSkus(id: string): Promise<MallPublicSkuVO[]> {
    return this.call<MallPublicSkuVO[]>(
      'GET',
      `/app/mall/public/products/${encodeURIComponent(id)}/skus`,
    );
  }

  // ==================== 购物车 (/cart) ====================

  async getCart(): Promise<MallCartVO> {
    return this.call<MallCartVO>('GET', '/app/mall/cart');
  }

  async getCartExpectError(expectedCodes: number[]): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError('GET', '/app/mall/cart', expectedCodes);
  }

  async addCartItem(input: { skuId: string; qty: number }): Promise<MallCartVO> {
    return this.call<MallCartVO>('POST', '/app/mall/cart/items', { data: input });
  }

  async updateCartItems(input: {
    skuId?: string;
    qty?: number;
    selected?: 0 | 1;
    selectAll?: boolean;
  }): Promise<MallCartVO> {
    return this.call<MallCartVO>('PUT', '/app/mall/cart/items', { data: input });
  }

  async deleteCartItems(skuIds: string[]): Promise<MallCartVO> {
    return this.call<MallCartVO>('DELETE', '/app/mall/cart/items', { data: { skuIds } });
  }

  // ==================== 收货地址 (/addresses) ====================

  async listAddresses(): Promise<MallAddressVO[]> {
    return this.call<MallAddressVO[]>('GET', '/app/mall/addresses');
  }

  async createAddress(input: MallAddressSaveInput): Promise<MallAddressVO> {
    return this.call<MallAddressVO>('POST', '/app/mall/addresses', { data: input });
  }

  async updateAddress(id: string, input: MallAddressSaveInput): Promise<MallAddressVO> {
    return this.call<MallAddressVO>(
      'PUT',
      `/app/mall/addresses/${encodeURIComponent(id)}`,
      { data: input },
    );
  }

  async setDefaultAddress(id: string): Promise<MallAddressVO> {
    return this.call<MallAddressVO>(
      'PUT',
      `/app/mall/addresses/${encodeURIComponent(id)}/default`,
    );
  }

  async deleteAddress(id: string): Promise<void> {
    await this.call<void>('DELETE', `/app/mall/addresses/${encodeURIComponent(id)}`);
  }

  // ==================== 订单与支付 (/orders) ====================

  async previewOrder(input: MallOrderPreviewInput): Promise<MallOrderPreviewVO> {
    return this.call<MallOrderPreviewVO>('POST', '/app/mall/orders/preview', { data: input });
  }

  async createOrder(input: MallOrderCreateInput): Promise<MallOrderVO> {
    return this.call<MallOrderVO>('POST', '/app/mall/orders', { data: input });
  }

  async createOrderExpectError(
    input: MallOrderCreateInput,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError('POST', '/app/mall/orders', expectedCodes, { data: input });
  }

  /**
   * 发起原始下单请求并返回 HTTP 状态与信封，供并发防超卖与防重提交测试采集结算结果。
   */
  async createOrderRaw(
    input: MallOrderCreateInput,
  ): Promise<{ status: number; envelope: ResultEnvelope<MallOrderVO | null> }> {
    const resp = await this.fetchRaw('POST', '/app/mall/orders', { data: input });
    const status = resp.status();
    const raw = await resp.text();
    const envelope = JSON.parse(raw) as ResultEnvelope<MallOrderVO | null>;
    return { status, envelope };
  }

  async pageOrders(
    params: { current?: number; size?: number; status?: MallOrderStatus } = {},
  ): Promise<PageResult<MallOrderVO>> {
    return this.call<PageResult<MallOrderVO>>('GET', '/app/mall/orders/page', {
      params: { current: 1, size: 10, ...params },
    });
  }

  async getOrderDetail(orderNo: string): Promise<MallOrderVO> {
    return this.call<MallOrderVO>('GET', `/app/mall/orders/${encodeURIComponent(orderNo)}`);
  }

  async getOrderDetailExpectError(
    orderNo: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError(
      'GET',
      `/app/mall/orders/${encodeURIComponent(orderNo)}`,
      expectedCodes,
    );
  }

  async cancelOrder(orderNo: string): Promise<MallOrderVO> {
    return this.call<MallOrderVO>(
      'POST',
      `/app/mall/orders/${encodeURIComponent(orderNo)}/cancel`,
    );
  }

  async confirmReceive(orderNo: string): Promise<MallOrderVO> {
    return this.call<MallOrderVO>(
      'POST',
      `/app/mall/orders/${encodeURIComponent(orderNo)}/confirm-receive`,
    );
  }

  async confirmReceiveExpectError(
    orderNo: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError(
      'POST',
      `/app/mall/orders/${encodeURIComponent(orderNo)}/confirm-receive`,
      expectedCodes,
    );
  }

  async initiatePay(
    orderNo: string,
    input: { channel: MallPayChannelType; tradeScene?: MallPayTradeScene; appId?: string; returnUrl?: string },
  ): Promise<MallPayUnifiedOrderResult> {
    return this.call<MallPayUnifiedOrderResult>(
      'POST',
      `/app/mall/orders/${encodeURIComponent(orderNo)}/pay`,
      { data: input },
    );
  }

  async initiatePayExpectError(
    orderNo: string,
    input: { channel: MallPayChannelType; tradeScene?: MallPayTradeScene; appId?: string; returnUrl?: string },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError(
      'POST',
      `/app/mall/orders/${encodeURIComponent(orderNo)}/pay`,
      expectedCodes,
      { data: input },
    );
  }

  async confirmMockPay(
    orderNo: string,
    input: { reason?: string } = {},
  ): Promise<MallMockPayResultVO> {
    return this.call<MallMockPayResultVO>(
      'POST',
      `/app/mall/orders/${encodeURIComponent(orderNo)}/mock-pay`,
      { data: input },
    );
  }

  async confirmMockPayExpectError(
    orderNo: string,
    expectedCodes: number[],
    input: { reason?: string } = {},
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError(
      'POST',
      `/app/mall/orders/${encodeURIComponent(orderNo)}/mock-pay`,
      expectedCodes,
      { data: input },
    );
  }

  // ==================== 整单售后与私有凭证 (/after-sales) ====================

  async uploadAfterSaleEvidence(
    buffer: Buffer,
    filename = 'e2e-evidence.png',
    mimeType = 'image/png',
  ): Promise<MallMediaUploadVO> {
    return this.call<MallMediaUploadVO>('POST', '/app/mall/after-sales/evidence/upload', {
      multipart: {
        file: { name: filename, mimeType, buffer },
      },
    });
  }

  async uploadAfterSaleEvidenceExpectError(
    buffer: Buffer,
    expectedCodes: number[],
    filename = 'e2e-bad-evidence.png',
    mimeType = 'image/png',
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError(
      'POST',
      '/app/mall/after-sales/evidence/upload',
      expectedCodes,
      {
        multipart: {
          file: { name: filename, mimeType, buffer },
        },
      },
    );
  }

  async applyAfterSale(input: MallAfterSaleApplyInput): Promise<MallAfterSaleVO> {
    return this.call<MallAfterSaleVO>('POST', '/app/mall/after-sales', { data: input });
  }

  async applyAfterSaleExpectError(
    input: MallAfterSaleApplyInput,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError('POST', '/app/mall/after-sales', expectedCodes, {
      data: input,
    });
  }

  async pageAfterSales(
    params: {
      current?: number;
      size?: number;
      status?: MallAfterSaleStatus;
      afterSaleType?: MallAfterSaleType;
    } = {},
  ): Promise<PageResult<MallAfterSaleVO>> {
    return this.call<PageResult<MallAfterSaleVO>>('GET', '/app/mall/after-sales/page', {
      params: { current: 1, size: 10, ...params },
    });
  }

  async getAfterSaleDetail(afterSaleNo: string): Promise<MallAfterSaleVO> {
    return this.call<MallAfterSaleVO>(
      'GET',
      `/app/mall/after-sales/${encodeURIComponent(afterSaleNo)}`,
    );
  }

  async getAfterSaleDetailExpectError(
    afterSaleNo: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError(
      'GET',
      `/app/mall/after-sales/${encodeURIComponent(afterSaleNo)}`,
      expectedCodes,
    );
  }

  async submitReturnLogistics(
    afterSaleNo: string,
    input: { returnCompany: string; returnNo: string },
  ): Promise<MallAfterSaleVO> {
    return this.call<MallAfterSaleVO>(
      'POST',
      `/app/mall/after-sales/${encodeURIComponent(afterSaleNo)}/return-logistics`,
      { data: input },
    );
  }

  async cancelAfterSale(afterSaleNo: string): Promise<MallAfterSaleVO> {
    return this.call<MallAfterSaleVO>(
      'POST',
      `/app/mall/after-sales/${encodeURIComponent(afterSaleNo)}/cancel`,
    );
  }
}
