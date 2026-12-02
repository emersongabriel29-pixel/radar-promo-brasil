// ignore: deprecated_member_use
import 'package:flutter/material.dart';

class FeaturedStore {
  final String id;
  final String name;
  final String queryTerm;
  final Color bgColor;
  final Color textColor;
  final String integrationId;
  final String portalUrl;
  final String modeLabel;

  const FeaturedStore({
    required this.id,
    required this.name,
    required this.queryTerm,
    required this.bgColor,
    required this.textColor,
    required this.integrationId,
    required this.portalUrl,
    required this.modeLabel,
  });
}

class MarketplaceIntegration {
  final String id;
  final String name;
  final String group;
  final String route;
  final String portalUrl;
  final List<String> capabilities;
  final String authModel;
  final String limits;
  final Color accent;
  final String storeKey;

  const MarketplaceIntegration({
    required this.id,
    required this.name,
    required this.group,
    required this.route,
    required this.portalUrl,
    required this.capabilities,
    required this.authModel,
    required this.limits,
    required this.accent,
    required this.storeKey,
  });
}

const List<String> defaultTrendingSearches = [
  'PlayStation 5',
  'Air Fryer',
  'SSD NVMe',
  'iPhone',
  'Smart TV 4K',
];

const List<FeaturedStore> featuredStores = [
  FeaturedStore(
    id: 'amazon',
    name: 'Amazon',
    queryTerm: 'Amazon',
    bgColor: Color(0xFF222222),
    textColor: Colors.white,
    integrationId: 'AMAZON',
    portalUrl: 'https://www.amazon.com.br/',
    modeLabel: 'Buscar ofertas',
  ),
  FeaturedStore(
    id: 'mercado-livre',
    name: 'Mercado Livre',
    queryTerm: 'Mercado Livre',
    bgColor: Color(0xFFFFE600),
    textColor: Color(0xFF1E293B),
    integrationId: 'MERCADOLIVRE',
    portalUrl: 'https://www.mercadolivre.com.br/',
    modeLabel: 'Buscar ofertas',
  ),
  FeaturedStore(
    id: 'aliexpress',
    name: 'AliExpress',
    queryTerm: 'AliExpress',
    bgColor: Color(0xFFFF2651),
    textColor: Colors.black,
    integrationId: 'ALIEXPRESS',
    portalUrl: 'https://pt.aliexpress.com/',
    modeLabel: 'Buscar ofertas',
  ),
  FeaturedStore(
    id: 'shopee',
    name: 'Shopee',
    queryTerm: 'Shopee',
    bgColor: Color(0xFFF6412E),
    textColor: Colors.black,
    integrationId: 'SHOPEE',
    portalUrl: 'https://shopee.com.br/',
    modeLabel: 'Buscar ofertas',
  ),
  FeaturedStore(
    id: 'magalu',
    name: 'Magalu',
    queryTerm: 'Magalu',
    bgColor: Color(0xFF0E89FF),
    textColor: Colors.black,
    integrationId: 'MAGALU',
    portalUrl: 'https://www.magazineluiza.com.br/',
    modeLabel: 'Buscar ofertas',
  ),
  FeaturedStore(
    id: 'kabum',
    name: 'KaBuM!',
    queryTerm: 'KaBuM!',
    bgColor: Color(0xFFFF6500),
    textColor: Colors.black,
    integrationId: 'RETAIL_PARTNERS',
    portalUrl: 'https://www.kabum.com.br/',
    modeLabel: 'Buscar ofertas',
  ),
];

const List<String> allDirectoryStores = [
  'Amazon',
  'Mercado Livre',
  'Shopee',
  'AliExpress',
  'Magalu',
  'KaBuM!',
  'Casas Bahia',
  'Americanas',
  'SHEIN',
  'Temu',
  'Lomadee',
  'Hotmart',
];

const List<String> integrationGroups = [
  'Todos',
  'API Oficial',
  'Importação de Link',
  'Rede de Afiliados',
  'Infraestrutura & Feed',
];

const List<MarketplaceIntegration> marketplaceIntegrations = [
  MarketplaceIntegration(
    id: 'AMAZON',
    name: 'Amazon Brasil',
    group: 'API Oficial',
    route: '/api/integrations/amazon',
    portalUrl: 'https://associados.amazon.com.br/creatorsapi/docs/en-us/onboarding/register-for-creators-api',
    capabilities: ['Referência do projeto · não homologada neste aplicativo'],
    authModel: 'Configuração administrada no Radar Promo Brasil. Não informe credenciais no aplicativo.',
    limits: 'A presença neste diretório não comprova configuração, conexão ou operação da integração.',
    accent: Color(0xFF222222),
    storeKey: 'amazon',
  ),
  MarketplaceIntegration(
    id: 'SHOPEE',
    name: 'Shopee Afiliados',
    group: 'API Oficial',
    route: '/api/integrations/shopee',
    portalUrl: 'https://affiliate.shopee.com.br/',
    capabilities: ['Referência do projeto · não homologada neste aplicativo'],
    authModel: 'Configuração administrada no Radar Promo Brasil. Não informe credenciais no aplicativo.',
    limits: 'A presença neste diretório não comprova configuração, conexão ou operação da integração.',
    accent: Color(0xFFF6412E),
    storeKey: 'shopee',
  ),
  MarketplaceIntegration(
    id: 'LOMADEE',
    name: 'Lomadee',
    group: 'Rede de Afiliados',
    route: '/api/integrations/lomadee',
    portalUrl: 'https://docs.lomadee.com.br/llms.txt',
    capabilities: ['Referência do projeto · não homologada neste aplicativo'],
    authModel: 'Configuração administrada no Radar Promo Brasil. Não informe credenciais no aplicativo.',
    limits: 'A presença neste diretório não comprova configuração, conexão ou operação da integração.',
    accent: Color(0xFF1D4ED8),
    storeKey: 'lomadee',
  ),
  MarketplaceIntegration(
    id: 'MERCADOLIVRE',
    name: 'Mercado Livre',
    group: 'Importação de Link',
    route: '/api/integrations/marketplaces',
    portalUrl: 'https://www.mercadolivre.com.br/afiliados',
    capabilities: ['Referência do projeto · não homologada neste aplicativo'],
    authModel: 'Configuração administrada no Radar Promo Brasil. Não informe credenciais no aplicativo.',
    limits: 'A presença neste diretório não comprova configuração, conexão ou operação da integração.',
    accent: Color(0xFFB45309),
    storeKey: 'mercado-livre',
  ),
  MarketplaceIntegration(
    id: 'ALIEXPRESS',
    name: 'AliExpress',
    group: 'API Oficial',
    route: '/api/integrations/aliexpress',
    portalUrl: 'https://portals.aliexpress.com/',
    capabilities: ['Referência do projeto · não homologada neste aplicativo'],
    authModel: 'Configuração administrada no Radar Promo Brasil. Não informe credenciais no aplicativo.',
    limits: 'A presença neste diretório não comprova configuração, conexão ou operação da integração.',
    accent: Color(0xFFFF2651),
    storeKey: 'aliexpress',
  ),
  MarketplaceIntegration(
    id: 'MAGALU',
    name: 'Magalu / Parceiro Magalu',
    group: 'Importação de Link',
    route: '/api/integrations/magalu',
    portalUrl: 'https://developers.magalu.com/docs/',
    capabilities: ['Referência do projeto · não homologada neste aplicativo'],
    authModel: 'Configuração administrada no Radar Promo Brasil. Não informe credenciais no aplicativo.',
    limits: 'A presença neste diretório não comprova configuração, conexão ou operação da integração.',
    accent: Color(0xFF0E89FF),
    storeKey: 'magalu',
  ),
  MarketplaceIntegration(
    id: 'SHEIN',
    name: 'SHEIN Brasil',
    group: 'Importação de Link',
    route: '/api/integrations/shein',
    portalUrl: 'https://m.shein.com/br/affiliate/',
    capabilities: ['Referência do projeto · não homologada neste aplicativo'],
    authModel: 'Configuração administrada no Radar Promo Brasil. Não informe credenciais no aplicativo.',
    limits: 'A presença neste diretório não comprova configuração, conexão ou operação da integração.',
    accent: Color(0xFF18181B),
    storeKey: 'shein',
  ),
  MarketplaceIntegration(
    id: 'TEMU',
    name: 'Temu Afiliados',
    group: 'Importação de Link',
    route: '/api/integrations/temu',
    portalUrl: 'https://www.temu.com/',
    capabilities: ['Referência do projeto · não homologada neste aplicativo'],
    authModel: 'Configuração administrada no Radar Promo Brasil. Não informe credenciais no aplicativo.',
    limits: 'A presença neste diretório não comprova configuração, conexão ou operação da integração.',
    accent: Color(0xFFFB7701),
    storeKey: 'temu',
  ),
  MarketplaceIntegration(
    id: 'AWIN',
    name: 'Awin',
    group: 'Rede de Afiliados',
    route: '/api/integrations/awin',
    portalUrl: 'https://www.awin.com/br',
    capabilities: ['Referência do projeto · não homologada neste aplicativo'],
    authModel: 'Configuração administrada no Radar Promo Brasil. Não informe credenciais no aplicativo.',
    limits: 'A presença neste diretório não comprova configuração, conexão ou operação da integração.',
    accent: Color(0xFF0F172A),
    storeKey: 'awin',
  ),
  MarketplaceIntegration(
    id: 'ADMITAD',
    name: 'Admitad & Rakuten',
    group: 'Rede de Afiliados',
    route: '/api/integrations/admitad',
    portalUrl: 'https://www.admitad.com/br/',
    capabilities: ['Referência do projeto · não homologada neste aplicativo'],
    authModel: 'Configuração administrada no Radar Promo Brasil. Não informe credenciais no aplicativo.',
    limits: 'A presença neste diretório não comprova configuração, conexão ou operação da integração.',
    accent: Color(0xFF334155),
    storeKey: 'admitad',
  ),
  MarketplaceIntegration(
    id: 'RETAIL_PARTNERS',
    name: 'KaBuM!, Casas Bahia, Americanas & Hotmart',
    group: 'Rede de Afiliados',
    route: '/api/integrations/marketplaces',
    portalUrl: 'https://radar-promo-brasil.hatchable.site',
    capabilities: ['Referência do projeto · não homologada neste aplicativo'],
    authModel: 'Configuração administrada no Radar Promo Brasil. Não informe credenciais no aplicativo.',
    limits: 'A presença neste diretório não comprova configuração, conexão ou operação da integração.',
    accent: Color(0xFF1769E0),
    storeKey: 'parceiros',
  ),
  MarketplaceIntegration(
    id: 'SUPABASE_FEED',
    name: 'Supabase Edge Function (Feed Público)',
    group: 'Infraestrutura & Feed',
    route: 'https://runnmpzkomcdawwzuift.supabase.co/functions/v1/radar-offers-feed',
    portalUrl: 'https://github.com/emersongabriel29-pixel/radar-promo-brasil',
    capabilities: ['Referência do projeto · não homologada neste aplicativo'],
    authModel: 'Configuração administrada no Radar Promo Brasil. Não informe credenciais no aplicativo.',
    limits: 'A presença neste diretório não comprova configuração, conexão ou operação da integração.',
    accent: Color(0xFF087D5B),
    storeKey: 'supabase',
  ),
];
