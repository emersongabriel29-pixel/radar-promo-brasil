import 'dart:convert';
// Keep compatibility with Flutter versions before Material UI was split.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../services/theme_preference.dart';
import '../design/radar_theme.dart';
import '../models/offer.dart';
import '../services/local_price_matches.dart';

import '../data/marketplace_catalog.dart';

class SavedSearchesScreen extends StatefulWidget {
  const SavedSearchesScreen({super.key, required this.onSearch, this.loadedOffers = const []});
  final ValueChanged<String> onSearch;
  final List<Offer> loadedOffers;
  @override
  State<SavedSearchesScreen> createState() => _SavedSearchesScreenState();
}

class _SavedSearchesScreenState extends State<SavedSearchesScreen> {
  final input = TextEditingController();
  List<String> searches = [];
  Map<String, double> targetPrices = {};
  Map<String, String> preferredStores = {};
  Set<String> mutedSearches = {};
  bool ready = false;

  @override
  void initState() {
    super.initState();
    _read();
  }

  Future<void> _read() async {
    final prefs = await SharedPreferences.getInstance();
    final storedPrices = prefs.getString('saved_search_target_prices');
    final prices = <String, double>{};
    if (storedPrices != null) {
      try {
        final decoded = jsonDecode(storedPrices);
        if (decoded is Map) {
          for (final entry in decoded.entries) {
            final value = entry.value;
            if (entry.key is String && value is num && value.isFinite && value > 0) {
              prices[entry.key as String] = value.toDouble();
            }
          }
        }
      } catch (_) { /* Invalid local preference is ignored. */ }
    }
    final storedStores = prefs.getString('saved_search_stores');
    final stores = <String, String>{};
    if (storedStores != null) {
      try {
        final decoded = jsonDecode(storedStores);
        if (decoded is Map) {
          for (final entry in decoded.entries) {
            final value = entry.value;
            if (entry.key is String && value is String && value.trim().isNotEmpty) {
              stores[entry.key as String] = value.trim();
            }
          }
        }
      } catch (_) { /* Invalid local preference is ignored. */ }
    }
    if (mounted) {
      setState(() {
        searches = prefs.getStringList('saved_searches') ?? [];
        targetPrices = prices;
        preferredStores = stores;
        mutedSearches = (prefs.getStringList('saved_search_muted') ?? []).toSet();
        ready = true;
      });
    }
  }

  @override
  void dispose() {
    input.dispose();
    super.dispose();
  }

  Future<void> _add() async {
    FocusScope.of(context).unfocus();
    final term = input.text.trim();
    if (term.isEmpty) return;
    final next = [...searches];
    if (!next.any((s) => s.toLowerCase() == term.toLowerCase())) next.add(term);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setStringList('saved_searches', next);
    if (mounted) {
      setState(() {
        searches = next;
        input.clear();
      });
    }
  }

  Future<void> _editTarget(String term) async {
    // Keep the input owned by the dialog rather than disposing a controller
    // while Flutter is still unmounting its focused TextField.
    var inputValue = targetPrices[term]?.toStringAsFixed(2).replaceAll('.', ',') ?? '';
    final value = await showDialog<double>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        scrollable: true,
        title: Text('Preço desejado: $term'),
        content: TextFormField(
          initialValue: inputValue,
          autofocus: false,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          onChanged: (value) => inputValue = value,
          decoration: const InputDecoration(
            labelText: 'Preço máximo (R\$)',
            helperText: 'Alerta local ao atualizar ofertas; sem monitoramento em segundo plano.',
            helperMaxLines: 3,
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('Cancelar'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, -1.0),
            child: const Text('Sem limite'),
          ),
          FilledButton(
            onPressed: () {
              final raw = inputValue.trim().replaceAll(' ', '');
              final normalized = raw.contains(',')
                  ? raw.replaceAll('.', '').replaceAll(',', '.')
                  : raw;
              final amount = double.tryParse(normalized);
              if (amount == null || !amount.isFinite || amount <= 0 || amount > 100000000) {
                ScaffoldMessenger.of(dialogContext).showSnackBar(
                  const SnackBar(content: Text('Informe um preço válido maior que zero.')),
                );
                return;
              }
              Navigator.pop(dialogContext, amount);
            },
            child: const Text('Salvar'),
          ),
        ],
      ),
    );
    if (!mounted || value == null) return;
    final next = Map<String, double>.from(targetPrices);
    if (value < 0) {
      next.remove(term);
    } else {
      next[term] = value;
    }
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('saved_search_target_prices', jsonEncode(next));
    if (mounted) setState(() => targetPrices = next);
  }

  Future<void> _editStore(String term) async {
    var selected = preferredStores[term] ?? '';
    final chosen = await showDialog<String>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          scrollable: true,
          title: Text('Loja preferida: $term'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Restrinja o alerta local a uma loja específica ou acompanhe todas.'),
              const SizedBox(height: 12),
              DropdownButton<String>(
                isExpanded: true,
                value: allDirectoryStores.contains(selected) ? selected : '',
                items: [
                  const DropdownMenuItem(value: '', child: Text('Todas as lojas')),
                  for (final store in allDirectoryStores)
                    DropdownMenuItem(value: store, child: Text(store)),
                ],
                onChanged: (value) => setDialogState(() => selected = value ?? ''),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext),
              child: const Text('Cancelar'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(dialogContext, selected),
              child: const Text('Salvar'),
            ),
          ],
        ),
      ),
    );
    if (!mounted || chosen == null) return;
    final next = Map<String, String>.from(preferredStores);
    if (chosen.isEmpty) {
      next.remove(term);
    } else {
      next[term] = chosen;
    }
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('saved_search_stores', jsonEncode(next));
    if (mounted) setState(() => preferredStores = next);
  }

  Future<void> _toggleMute(String term) async {
    final next = Set<String>.from(mutedSearches);
    if (!next.add(term)) next.remove(term);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setStringList('saved_search_muted', next.toList());
    if (mounted) setState(() => mutedSearches = next);
  }

  Future<void> _remove(String term) async {
    final next = searches.where((s) => s != term).toList();
    final prices = Map<String, double>.from(targetPrices)..remove(term);
    final stores = Map<String, String>.from(preferredStores)..remove(term);
    final muted = Set<String>.from(mutedSearches)..remove(term);
    // Dismissible must leave the widget tree synchronously after dismissal.
    if (mounted) {
      setState(() {
        searches = next;
        targetPrices = prices;
        preferredStores = stores;
        mutedSearches = muted;
      });
    }
    final prefs = await SharedPreferences.getInstance();
    await prefs.setStringList('saved_searches', next);
    await prefs.setString('saved_search_target_prices', jsonEncode(prices));
    await prefs.setString('saved_search_stores', jsonEncode(stores));
    await prefs.setStringList('saved_search_muted', muted.toList());
  }

  @override
  Widget build(BuildContext context) => ListView(
    padding: const EdgeInsets.all(20),
    children: [
      const Text('Defina produtos ou lojas com preço desejado para destacar correspondências ao atualizar o feed.',style:TextStyle(fontSize:12,height:1.5)),
      const SizedBox(height:16),
      Row(children:[Expanded(child:TextField(controller:input,maxLength:120,textInputAction:TextInputAction.done,onSubmitted:(_)=>_add(),
        decoration:InputDecoration(labelText:'Produto ou loja',floatingLabelBehavior:FloatingLabelBehavior.never,counterText:'',
          border:OutlineInputBorder(borderRadius:BorderRadius.circular(28)),enabledBorder:OutlineInputBorder(borderRadius:BorderRadius.circular(28),borderSide:BorderSide(color:Theme.of(context).dividerColor))))),
        const SizedBox(width:8),IconButton.filled(tooltip:'Salvar busca',constraints:const BoxConstraints(minWidth:48,minHeight:48),
          style:IconButton.styleFrom(backgroundColor:RadarPalette.brand,foregroundColor:Colors.white),onPressed:ready?_add:null,icon:const Icon(Icons.add)),
      ]),
      if (!ready) const Center(child: CircularProgressIndicator()),
      if (ready && searches.isEmpty)
        Card(margin:const EdgeInsets.symmetric(vertical:12),child:Container(width:double.infinity,constraints:const BoxConstraints(minHeight:130),alignment:Alignment.center,padding:const EdgeInsets.all(24),child:const Text('Suas buscas salvas aparecerão aqui.',textAlign:TextAlign.center,style:TextStyle(fontSize:12)))),
      ...searches.map(
        (term) => Dismissible(
          key: ValueKey(term),
          direction: DismissDirection.endToStart,
          background: Container(alignment: Alignment.centerRight, padding: const EdgeInsets.all(16),
            color: Theme.of(context).colorScheme.errorContainer,
            child: Icon(Icons.delete_outline, color: Theme.of(context).colorScheme.onErrorContainer)),
          onDismissed: (_) => _remove(term),
          child: Card(
          child: ListTile(
            leading: const Icon(Icons.search),
            title: Text(term),
            subtitle: Text('${mutedSearches.contains(term) ? 'Pausada localmente · ' : ''}'
                '${preferredStores.containsKey(term) ? 'Loja: ${preferredStores[term]} · ' : ''}'
                '${targetPrices.containsKey(term) ? 'Preço desejado: R\$ ${targetPrices[term]!.toStringAsFixed(2).replaceAll('.', ',')}' : 'Sem preço máximo'}'
                '${!mutedSearches.contains(term) && targetPrices.containsKey(term) ? ' · ${LocalPriceMatches.find(widget.loadedOffers, query: term, maximumPrice: targetPrices[term]!, store: preferredStores[term] ?? '').length} correspondência(s) nas ofertas carregadas' : ''}'),
            onTap: () => widget.onSearch(term),
            onLongPress: () => _editTarget(term),
            trailing: PopupMenuButton<String>(
              tooltip: 'Opções da busca',
              onSelected: (action) {
                if (action == 'price') _editTarget(term);
                if (action == 'store') _editStore(term);
                if (action == 'mute') _toggleMute(term);
                if (action == 'remove') _remove(term);
              },
              itemBuilder: (_) => [
                const PopupMenuItem(value: 'price', child: Text('Definir preço desejado')),
                const PopupMenuItem(value: 'store', child: Text('Filtrar loja da busca')),
                PopupMenuItem(value: 'mute', child: Text(mutedSearches.contains(term) ? 'Reativar busca' : 'Pausar busca')),
                const PopupMenuItem(value: 'remove', child: Text('Excluir busca')),
              ],
            ),
          ),
          ),
        ),
      ),
      const SizedBox(height: 16),
      const Text(
        'Para excluir uma busca, use o menu de opções ou deslize o cartão. Pausar também desativa seus alertas locais.',
      ),
      const SizedBox(height: 8),
      Text(
        'As buscas ficam neste aparelho. Alertas de preço são verificados quando as ofertas são carregadas; não há notificações em segundo plano.',
        style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant),
      ),
    ],
  );
}

class PreferencesScreen extends StatefulWidget {
  const PreferencesScreen({super.key});
  @override
  State<PreferencesScreen> createState() => _PreferencesScreenState();
}

class _PreferencesScreenState extends State<PreferencesScreen> {
  bool working = false;
  Future<void> _clear() async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Apagar dados locais?'),
        content: const Text(
          'Seus favoritos e buscas salvas serão removidos deste aparelho.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancelar'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Apagar'),
          ),
        ],
      ),
    );
    if (confirm != true || !mounted) return;
    setState(() => working = true);
    final prefs = await SharedPreferences.getInstance();
    for (final key in [
      'favorites',
      'saved_offers',
      'saved_searches',
      'saved_search_target_prices',
      'saved_search_stores',
      'saved_search_muted',
      'saved_coupons_v1',
      'price_alert_seen_v1',
      'last_real_offers_v1',
    ]) {
      await prefs.remove(key);
    }
    if (!mounted) return;
    setState(() => working = false);
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(const SnackBar(content: Text('Dados locais apagados.')));
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(toolbarHeight: RadarLayout.toolbarHeight(context), title: const Text('Preferências')),
    body: ListView(
      padding: const EdgeInsets.all(20),
      children: [
        const ListTile(
          leading: Icon(Icons.phone_android),
          title: Text('Dados neste aparelho'),
          subtitle: Text(
            'Favoritos e buscas salvas não são sincronizados com uma conta.',
          ),
        ),
        const ListTile(
          leading: Icon(Icons.notifications_none),
          title: Text('Notificações'),
          subtitle: Text('Alertas locais de preço ao carregar ofertas; push em segundo plano indisponível.'),
        ),
        const SizedBox(height: 12),
        ValueListenableBuilder<ThemeMode>(
          valueListenable: AppThemePreference.mode,
          builder: (context, selected, _) => ListTile(
            leading: const Icon(Icons.palette_outlined),
            title: const Text('Aparência'),
            subtitle: const Text('Tema do aparelho, claro ou escuro'),
            trailing: DropdownButton<ThemeMode>(
              value: selected,
              items: const [
                DropdownMenuItem(value: ThemeMode.system, child: Text('Sistema')),
                DropdownMenuItem(value: ThemeMode.light, child: Text('Claro')),
                DropdownMenuItem(value: ThemeMode.dark, child: Text('Escuro')),
              ],
              onChanged: (value) {
                if (value != null) AppThemePreference.setMode(value);
              },
            ),
          ),
        ),
        const SizedBox(height: 20),
        OutlinedButton.icon(
          onPressed: working ? null : _clear,
          icon: const Icon(Icons.delete_outline),
          label: const Text('Apagar favoritos e buscas'),
        ),
      ],
    ),
  );
}

class PrivacyScreen extends StatelessWidget {
  const PrivacyScreen({super.key});
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(toolbarHeight: RadarLayout.toolbarHeight(context), title: const Text('Privacidade')),
    body: const SingleChildScrollView(
      padding: EdgeInsets.all(22),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Você controla seus dados',
            style: TextStyle(fontSize: 24, fontWeight: FontWeight.w900),
          ),
          SizedBox(height: 18),
          Text(
            'Favoritos e buscas salvas ficam no armazenamento local do aplicativo. Você pode removê-los em Preferências.',
          ),
          SizedBox(height: 18),
          Text(
            'Ao pesquisar ou atualizar o feed, o texto da busca, a categoria e a página são enviados ao serviço de ofertas. A conexão também revela informações técnicas, como seu endereço IP, aos serviços envolvidos.',
          ),
          SizedBox(height: 18),
          Text(
            'Imagens são carregadas dos endereços fornecidos pelas ofertas. Ao abrir uma loja, o navegador acessa o link de afiliado, sujeito às políticas da loja e da rede de afiliados.',
          ),
          SizedBox(height: 18),
          Text(
            'Preços e disponibilidade podem mudar. Ofertas salvas são uma cópia do momento em que foram consultadas; confira o valor final na loja.',
          ),
          SizedBox(height: 18),
          Text(
            'Consultar ofertas e usar favoritos locais não exige conta. Ao abrir Minha conta no navegador, e-mail, votos, comentários, favoritos da conta e preferências são tratados pelo serviço de comunidade. Essa sessão fica no navegador. Os avisos de respostas aparecem na conta; notificações push ainda não estão disponíveis.',
          ),
        ],
      ),
    ),
  );
}
