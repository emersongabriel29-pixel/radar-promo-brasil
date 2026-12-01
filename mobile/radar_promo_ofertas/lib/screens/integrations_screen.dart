// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../data/marketplace_catalog.dart';
import '../design/radar_theme.dart';

/// Displays the official marketplace connectors, auth models, and transparent limits.
class IntegrationsScreen extends StatefulWidget {
  const IntegrationsScreen({super.key, this.onSelectStore});

  final ValueChanged<String>? onSelectStore;

  @override
  State<IntegrationsScreen> createState() => _IntegrationsScreenState();
}

class _IntegrationsScreenState extends State<IntegrationsScreen> {
  String selectedGroup = 'Todos';
  final searchController = TextEditingController();

  static const Map<String, String> _storeQueryByIntegrationId = {
    'AMAZON': 'Amazon',
    'SHOPEE': 'Shopee',
    'LOMADEE': 'Lomadee',
    'MERCADOLIVRE': 'Mercado Livre',
    'ALIEXPRESS': 'AliExpress',
    'MAGALU': 'Magalu',
    'SHEIN': 'SHEIN',
    'TEMU': 'Temu',
    'RETAIL_PARTNERS': 'KaBuM!',
  };

  @override
  void dispose() {
    searchController.dispose();
    super.dispose();
  }

  Future<void> _openPortal(String rawUrl) async {
    final uri = Uri.tryParse(rawUrl);
    if (uri == null || uri.scheme != 'https' || uri.host.isEmpty || uri.userInfo.isNotEmpty) {
      return;
    }
    try {
      final opened = await launchUrl(uri, mode: LaunchMode.externalApplication);
      if (!opened && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Não foi possível abrir o portal oficial no navegador.')),
        );
      }
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Não foi possível abrir o portal oficial no navegador.')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final query = searchController.text.trim().toLowerCase();
    final filtered = marketplaceIntegrations.where((item) {
      if (selectedGroup != 'Todos' && item.group != selectedGroup) return false;
      if (query.isEmpty) return true;
      return '${item.name} ${item.group} ${item.authModel} ${item.capabilities.join(' ')}'
          .toLowerCase()
          .contains(query);
    }).toList();

    return Scaffold(
      appBar: AppBar(
        toolbarHeight: RadarLayout.toolbarHeight(context),
        title: const Text('Marketplaces e integrações'),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text(
            'Diretório de marketplaces',
            style: Theme.of(context).textTheme.titleLarge,
          ),
          const SizedBox(height: 6),
          Text(
            'Referências do projeto, sem verificação de conexão nesta tela. O aplicativo continua usando o feed existente do Radar Promo Brasil.',
            style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant),
          ),
          const SizedBox(height: 14),
          TextField(
            controller: searchController,
            onChanged: (_) => setState(() {}),
            decoration: const InputDecoration(
              prefixIcon: Icon(Icons.search),
              labelText: 'Filtrar integração ou rede',
            ),
          ),
          const SizedBox(height: 12),
          SizedBox(
            height: 48 * MediaQuery.textScalerOf(context).scale(1).clamp(1.0, 2.0),
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: integrationGroups.length,
              separatorBuilder: (_, __) => const SizedBox(width: 8),
              itemBuilder: (context, index) {
                final group = integrationGroups[index];
                return ChoiceChip(
                  label: Text(group),
                  selected: selectedGroup == group,
                  onSelected: (_) => setState(() => selectedGroup = group),
                );
              },
            ),
          ),
          const SizedBox(height: 14),
          if (filtered.isEmpty)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 32),
              child: Center(child: Text('Nenhuma integração encontrada para o filtro informado.')),
            ),
          for (final item in filtered)
            Card(
              margin: const EdgeInsets.only(bottom: 12),
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Container(
                          width: 12,
                          height: 12,
                          decoration: BoxDecoration(
                            color: item.accent,
                            shape: BoxShape.circle,
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            item.name,
                            style: Theme.of(context).textTheme.titleMedium,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      item.group,
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        color: Theme.of(context).colorScheme.primary,
                      ),
                    ),
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: [
                        for (final cap in item.capabilities)
                          Chip(
                            label: Text(cap, style: const TextStyle(fontSize: 12)),
                            visualDensity: VisualDensity.compact,
                          ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Text(
                      item.authModel,
                      style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      item.limits,
                      style: TextStyle(
                        fontSize: 12,
                        color: Theme.of(context).colorScheme.onSurfaceVariant,
                      ),
                    ),
                    const SizedBox(height: 12),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        OutlinedButton.icon(
                          onPressed: () => _openPortal(item.portalUrl),
                          icon: const Icon(Icons.open_in_new, size: 18),
                          label: const Text('Portal oficial'),
                        ),
                        if (widget.onSelectStore != null &&
                            _storeQueryByIntegrationId[item.id] != null)
                          FilledButton.tonalIcon(
                            onPressed: () {
                              final storeQuery = _storeQueryByIntegrationId[item.id]!;
                              widget.onSelectStore!(storeQuery);
                              Navigator.of(context).maybePop();
                            },
                            icon: const Icon(Icons.filter_alt_outlined, size: 18),
                            label: const Text('Buscar ofertas'),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}
