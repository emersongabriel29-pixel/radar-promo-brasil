import 'dart:convert';
// Flutter 3.50 deprecates this import; retain compatibility with the pinned app dependencies.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../models/offer.dart';
import '../design/radar_theme.dart';

class _SavedCoupon {
  final String id;
  final String code;
  final String store;
  final String description;

  const _SavedCoupon({
    required this.id,
    required this.code,
    required this.store,
    required this.description,
  });

  factory _SavedCoupon.fromJson(Map<String, dynamic> json) => _SavedCoupon(
    id: (json['id'] ?? '').toString(),
    code: (json['code'] ?? '').toString(),
    store: (json['store'] ?? '').toString(),
    description: (json['description'] ?? '').toString(),
  );

  Map<String, dynamic> toJson() => {
    'id': id,
    'code': code,
    'store': store,
    'description': description,
  };
}

/// Catalog is based on the feed pages already loaded, not a complete server index.
/// Users can also save personal coupon codes locally on-device.
class StoresCouponsScreen extends StatefulWidget {
  const StoresCouponsScreen({
    super.key,
    required this.offers,
    required this.onOpen,
    this.embedded = false,
    this.initialCouponsOnly = false,
  });
  final bool embedded;
  final bool initialCouponsOnly;
  final List<Offer> offers;
  final ValueChanged<Offer> onOpen;

  @override
  State<StoresCouponsScreen> createState() => _StoresCouponsScreenState();
}

class _StoresCouponsScreenState extends State<StoresCouponsScreen> {
  static const _savedCouponsKey = 'saved_coupons_v1';
  final search = TextEditingController();
  late bool couponsOnly = widget.initialCouponsOnly;
  List<_SavedCoupon> savedCoupons = [];
  List<String> unreadableCoupons = [];

  @override
  void initState() {
    super.initState();
    _loadSavedCoupons();
  }

  Future<void> _loadSavedCoupons() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getStringList(_savedCouponsKey) ?? const <String>[];
      final parsed = <_SavedCoupon>[];
      final unreadable = <String>[];
      for (final entry in raw) {
        try {
          final decoded = jsonDecode(entry);
          if (decoded is Map<String, dynamic>) {
            final item = _SavedCoupon.fromJson(decoded);
            if (item.code.trim().isNotEmpty) { parsed.add(item); } else { unreadable.add(entry); }
          } else { unreadable.add(entry); }
        } catch (_) {
          unreadable.add(entry);
        }
      }
      if (mounted) setState(() { savedCoupons = parsed; unreadableCoupons = unreadable; });
    } catch (_) {
      // SharedPreferences unavailable in isolated widget tests without setup.
    }
  }

  Future<void> _persistSavedCoupons(List<_SavedCoupon> next) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setStringList(
      _savedCouponsKey,
      [...next.map((c) => jsonEncode(c.toJson())), ...unreadableCoupons],
    );
  }

  Future<void> _addPersonalCoupon() async {
    var code = '';
    var store = '';
    var description = '';
    final created = await showDialog<_SavedCoupon>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        scrollable: true,
        title: const Text('Salvar cupom pessoal'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextFormField(
              textCapitalization: TextCapitalization.characters,
              maxLength: 60,
              onChanged: (v) => code = v,
              decoration: const InputDecoration(labelText: 'Código do cupom'),
            ),
            const SizedBox(height: 10),
            TextFormField(
              maxLength: 80,
              onChanged: (v) => store = v,
              decoration: const InputDecoration(labelText: 'Loja (ex.: Amazon, Shopee)'),
            ),
            const SizedBox(height: 10),
            TextFormField(
              maxLength: 160,
              onChanged: (v) => description = v,
              decoration: const InputDecoration(labelText: 'Descrição (opcional)'),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('Cancelar'),
          ),
          FilledButton(
            onPressed: () {
              final cleanCode = code.trim();
              final cleanStore = store.trim();
              if (cleanCode.isEmpty || cleanStore.isEmpty) {
                ScaffoldMessenger.of(dialogContext).showSnackBar(
                  const SnackBar(content: Text('Informe o código do cupom e a loja.')),
                );
                return;
              }
              Navigator.pop(
                dialogContext,
                _SavedCoupon(
                  id: '${DateTime.now().microsecondsSinceEpoch}',
                  code: cleanCode,
                  store: cleanStore,
                  description: description.trim(),
                ),
              );
            },
            child: const Text('Salvar'),
          ),
        ],
      ),
    );
    if (!mounted || created == null) return;
    final next = [created, ...savedCoupons.where((coupon) => coupon.code != created.code || coupon.store.toLowerCase() != created.store.toLowerCase())];
    try {
      await _persistSavedCoupons(next);
      if (mounted) setState(() => savedCoupons = next);
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Não foi possível salvar a alteração. Tente novamente.')),
        );
      }
    }
  }

  Future<void> _removePersonalCoupon(String id) async {
    final next = savedCoupons.where((c) => c.id != id).toList();
    try {
      await _persistSavedCoupons(next);
      if (mounted) setState(() => savedCoupons = next);
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Não foi possível salvar a alteração. Tente novamente.')),
        );
      }
    }
  }

  @override
  void dispose() {
    search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final term = search.text.trim().toLowerCase();
    final groups = <String, List<Offer>>{};
    final seen = <String>{};
    for (final offer in widget.offers) {
      if (offer.id.isNotEmpty && !seen.add(offer.id)) continue;
      final store = offer.source.trim();
      if (store.isEmpty || !'$store ${offer.couponCode}'.toLowerCase().contains(term)) continue;
      if (couponsOnly && offer.couponCode.trim().isEmpty) continue;
      groups.putIfAbsent(store, () => []).add(offer);
    }
    final stores = groups.keys.toList()..sort((a, b) => a.toLowerCase().compareTo(b.toLowerCase()));
    final filteredSaved = savedCoupons.where((c) {
      if (term.isEmpty) return true;
      return '${c.code} ${c.store} ${c.description}'.toLowerCase().contains(term);
    }).toList();

    final content = ListView(
      padding: const EdgeInsets.all(14),
      children: [
        Text(
          couponsOnly ? 'Cupons das ofertas carregadas' : 'Explore lojas e cupons das ofertas carregadas',
          style: Theme.of(context).textTheme.titleLarge,
        ),
        const SizedBox(height: 8),
        const Text('Este catálogo é parcial. Cupons e validade devem ser confirmados na loja.'),
        const SizedBox(height: 14),
        TextField(
          controller: search,
          onChanged: (_) => setState(() {}),
          decoration: const InputDecoration(
            prefixIcon: Icon(Icons.search),
            labelText: 'Pesquisar loja ou cupom',
            border: OutlineInputBorder(),
          ),
        ),
        SwitchListTile(
          title: const Text('Somente ofertas com cupom'),
          value: couponsOnly,
          onChanged: (value) => setState(() => couponsOnly = value),
        ),
        Align(
          alignment: Alignment.centerLeft,
          child: OutlinedButton.icon(
            onPressed: _addPersonalCoupon,
            icon: const Icon(Icons.add),
            label: const Text('Salvar cupom pessoal'),
          ),
        ),
        if (filteredSaved.isNotEmpty) ...[
          const SizedBox(height: 14),
          Text('Seus cupons salvos neste aparelho', style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 8),
          for (final coupon in filteredSaved)
            Card(
              child: ListTile(
                leading: Icon(Icons.confirmation_number_outlined, color: Theme.of(context).colorScheme.primary),
                title: Text('${coupon.code} · ${coupon.store}'),
                subtitle: Text('${coupon.description.isNotEmpty ? '${coupon.description} · ' : ''}Cupom pessoal, validade não verificada'),
                trailing: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    IconButton(
                      tooltip: 'Copiar cupom',
                      icon: const Icon(Icons.copy),
                      onPressed: () async {
                        await Clipboard.setData(ClipboardData(text: coupon.code));
                        if (!context.mounted) return;
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(content: Text('Cupom copiado. Confira a validade na loja.')),
                        );
                      },
                    ),
                    IconButton(
                      tooltip: 'Excluir cupom salvo',
                      icon: const Icon(Icons.delete_outline),
                      onPressed: () => _removePersonalCoupon(coupon.id),
                    ),
                  ],
                ),
              ),
            ),
          const SizedBox(height: 12),
        ],
        if (stores.isEmpty)
          Card(child:Container(width:double.infinity,constraints:const BoxConstraints(minHeight:200),alignment:Alignment.center,padding:const EdgeInsets.all(28),child:const Text('Nenhuma loja encontrada nas ofertas carregadas.',textAlign:TextAlign.center,style:TextStyle(fontSize:14,fontWeight:FontWeight.w700)))),
        for (final store in stores)
          Card(
            child: ExpansionTile(
              leading: const Icon(Icons.storefront_outlined),
              title: Text(store),
              subtitle: Text('${groups[store]!.length} oferta(s) carregada(s)'),
              children: [
                for (final offer in groups[store]!)
                  ListTile(
                    title: Text(offer.title, maxLines: 2, overflow: TextOverflow.ellipsis),
                    subtitle: Text(
                      offer.couponCode.trim().isEmpty
                          ? 'Sem cupom informado'
                          : 'Cupom: ${offer.couponCode.trim()} — validade não confirmada',
                    ),
                    trailing: offer.couponCode.trim().isEmpty
                        ? const Icon(Icons.chevron_right)
                        : IconButton(
                            tooltip: 'Copiar cupom',
                            icon: const Icon(Icons.copy),
                            onPressed: () async {
                              await Clipboard.setData(ClipboardData(text: offer.couponCode));
                              if (!context.mounted) return;
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(content: Text('Cupom copiado. Confira a validade na loja.')),
                              );
                            },
                          ),
                    onTap: () => widget.onOpen(offer),
                  ),
              ],
            ),
          ),
      ],
    );
    return widget.embedded
        ? content
        : Scaffold(
            appBar: AppBar(
              toolbarHeight: RadarLayout.toolbarHeight(context),
              title: const Text('Lojas e cupons'),
            ),
            body: content,
          );
  }
}
