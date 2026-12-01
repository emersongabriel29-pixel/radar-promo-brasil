import 'dart:convert';

// Keep compatibility with Flutter versions before Material UI was split.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'screens/preferences.dart';
import 'screens/app_version.dart';
import 'screens/stores_coupons.dart';
import 'screens/integrations_screen.dart';
import 'data/marketplace_catalog.dart';

import 'package:intl/intl.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import 'services/api.dart';
import 'services/community.dart';
import 'services/theme_preference.dart';
import 'services/price_alerts.dart';
import 'services/android_price_notifications.dart';
import 'models/offer.dart';
import 'offer_image.dart';
import 'design/radar_theme.dart';
export 'design/radar_theme.dart' show RadarPalette;

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await AppThemePreference.load();
  runApp(const RadarPromoApp());
}

String formatRelativeOfferTime(DateTime? createdAt, {DateTime? now}) {
  if (createdAt == null) return '';
  final local = createdAt.toLocal();
  final diff = (now ?? DateTime.now()).difference(local);
  if (diff.isNegative || diff.inMinutes < 1) return 'agora';
  if (diff.inMinutes < 60) return 'há ${diff.inMinutes} min';
  if (diff.inHours < 24) return 'há ${diff.inHours} h';
  if (diff.inDays < 7) return 'há ${diff.inDays} d';
  return DateFormat('dd/MM/yyyy').format(local);
}

double? parseBrazilianPrice(String raw) {
  final value = raw.trim().replaceFirst(RegExp(r'^R\$\s*'), '');
  if (!RegExp(r'^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$').hasMatch(value)) {
    return null;
  }
  final parsed = double.tryParse(value.replaceAll('.', '').replaceAll(',', '.'));
  return parsed != null && parsed.isFinite && parsed > 0 ? parsed : null;
}

class RadarPromoApp extends StatelessWidget {
  const RadarPromoApp({super.key, this.api, this.community = const CommunityLinks(), this.builder});
  final OffersApi? api;
  final CommunityLinks community;
  final TransitionBuilder? builder;

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<ThemeMode>(
      valueListenable: AppThemePreference.mode,
      builder: (context, themeMode, _) => MaterialApp(
      debugShowCheckedModeBanner: false,
      builder: builder,
      themeMode: themeMode,
      darkTheme: RadarTheme.dark,
      title: 'Radar Promo Ofertas',
      theme: RadarTheme.light,
      home: HomeScreen(api: api, community: community),
      ),
    );
  }
}

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, this.api, this.community = const CommunityLinks()});
  final OffersApi? api;
  final CommunityLinks community;
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  late final api = widget.api ?? OffersApi();
  final search = TextEditingController();
  final favoritesSearch = TextEditingController();
  TextEditingController get activeSearch => tab == 2 ? favoritesSearch : search;
  int tab = 0;
  String sort = 'recent';
  String category = '';
  String storeFilter = '';
  List<Offer> offers = [];
  Set<String> favorites = {};
  Set<String> matchedOfferIds = {};
  Map<String, Offer> savedOffers = {};
  List<String> unreadableSavedOffers = [];
  final Set<String> knownCategories = {};
  final Set<String> knownStores = {};
  bool catalogLoading = false;
  bool catalogAvailable = false;
  bool catalogHasMore = false;
  int catalogPage = 0;
  String? catalogError;
  bool loadingMore = false;
  bool hasMore = false;
  int requestVersion = 0;
  int? pendingNextPage;
  bool loading = true;
  bool showingCachedOffers = false;
  String? error;
  int page = 1;
  int total = 0;

  @override
  void initState() {
    super.initState();
    _loadFavorites();
    _load();
    _loadCatalog();
  }

  @override
  void dispose() {
    search.dispose();
    favoritesSearch.dispose();
    super.dispose();
  }

  Future<void> _loadCatalog() async {
    if (catalogLoading) return;
    setState(() => catalogLoading = true);
    try {
      final result = await api.getCatalog(page: catalogPage + 1);
      if (!mounted) return;
      setState(() {
        knownCategories.addAll(result.categories);
        knownStores.addAll(result.stores);
        catalogPage++;
        catalogHasMore = result.hasMore;
        catalogAvailable = true;
        catalogError = null;
        catalogLoading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        catalogError = 'Catálogo indisponível. As categorias das ofertas carregadas continuam acessíveis.';
        catalogLoading = false;
      });
    }
  }

  Future<void> _loadFavorites() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = <String, Offer>{};
    final unreadable = <String>[];
    for (final raw in prefs.getStringList('saved_offers') ?? <String>[]) {
      try {
        final offer = Offer.fromJson(jsonDecode(raw) as Map<String, dynamic>);
        if (offer.id.isNotEmpty) {
          saved[offer.id] = offer;
        } else {
          unreadable.add(raw);
        }
      } catch (_) {
        // Keep original content for recovery; never discard a user's saved data
        // just because this app version cannot decode it.
        unreadable.add(raw);
      }
    }
    if (mounted) {
      setState(() {
        savedOffers = saved;
        unreadableSavedOffers = unreadable;
        favorites = {
          ...(prefs.getStringList('favorites') ?? []),
          ...saved.keys,
        };
      });
      await _persistFavorites();
    }
  }

  Future<void> _persistFavorites() async {
    final prefs = await SharedPreferences.getInstance();
    for (final offer in offers) {
      if (favorites.contains(offer.id)) savedOffers[offer.id] = offer;
    }
    await prefs.setStringList('favorites', favorites.toList());
    await prefs.setStringList(
      'saved_offers',
      [...savedOffers.values
          .where((o) => favorites.contains(o.id))
          .map((o) => jsonEncode(o.toJson())),
        ...unreadableSavedOffers],
    );
  }

  Future<void> _toggleFavorite(Offer offer) async {
    setState(() {
      if (favorites.remove(offer.id)) {
        savedOffers.remove(offer.id);
      } else {
        favorites.add(offer.id);
        savedOffers[offer.id] = offer;
      }
    });
    await _persistFavorites();
  }

  Future<void> _load({bool reset = true}) async {
    if (!reset && (loading || loadingMore || !hasMore)) return;
    final version = reset ? ++requestVersion : requestVersion;
    final targetPage = reset ? 1 : page + 1;
    setState(() {
      error = null;
      if (reset) {
        loading = true;
        loadingMore = false;
        pendingNextPage = null;
        offers = [];
        total = 0;
        page = 1;
        hasMore = false;
        showingCachedOffers = false;
      } else {
        loadingMore = true;
        pendingNextPage = targetPage;
      }
    });
    try {
      final result = await api.getOffers(
        page: targetPage,
        query: search.text.trim(),
        category: category,
        sort: sort,
      );
      if (!mounted || version != requestVersion || (!reset && pendingNextPage != targetPage)) return;
      setState(() {
        final merged = <String, Offer>{
          if (!reset)
            for (final offer in offers) offer.id: offer,
          for (final offer in result.offers) offer.id: offer,
        };
        offers = merged.values.toList();
        knownCategories.addAll(
          result.offers.map((offer) => offer.category.trim()).where((name) => name.isNotEmpty),
        );
        page = targetPage;
        pendingNextPage = null;
        total = result.total;
        hasMore = result.hasMore;
        loading = false;
        loadingMore = false;
        showingCachedOffers = false;
      });
      if (reset && offers.isNotEmpty && search.text.trim().isEmpty && category.isEmpty && sort == 'recent') {
        final prefs = await SharedPreferences.getInstance();
        await prefs.setStringList('last_real_offers_v1',
            offers.take(60).map((offer) => jsonEncode(offer.toJson())).toList());
      }
      await _persistFavorites();
      await _refreshAlertMatches();
      if (mounted) {
        final alerts = await PriceAlerts.check(offers);
        if (mounted && alerts.isNotEmpty) {
          final delivered = await AndroidPriceNotifications.show(alerts);
          await PriceAlerts.markDelivered(delivered);
          if (!mounted) return;
          ScaffoldMessenger.of(context).showSnackBar(SnackBar(
            content: Text('${alerts.length} oferta(s) encontradas dentro do preço desejado. Confira suas buscas.'),
            action: SnackBarAction(label: 'Ver buscas', onPressed: () => setState(() => tab = 3)),
          ));
        }
      }
    } catch (e) {
      if (!mounted || version != requestVersion || (!reset && pendingNextPage != targetPage)) return;
      final cached = <Offer>[];
      if (reset && search.text.trim().isEmpty && category.isEmpty && sort == 'recent') {
        try {
          final prefs = await SharedPreferences.getInstance();
          for (final raw in prefs.getStringList('last_real_offers_v1') ?? <String>[]) {
            final offer = Offer.fromJson(jsonDecode(raw) as Map<String, dynamic>);
            if (offer.id.isNotEmpty) cached.add(offer);
          }
        } catch (_) {
          cached.clear();
        }
      }
      if (!mounted || version != requestVersion) return;
      setState(() {
        pendingNextPage = null;
        loading = false;
        loadingMore = false;
        if (cached.isNotEmpty) {
          offers = cached;
          knownCategories.addAll(
            cached.map((offer) => offer.category.trim()).where((name) => name.isNotEmpty),
          );
          total = cached.length;
          hasMore = false;
          showingCachedOffers = true;
        }
        error = e.toString().replaceFirst('Exception: ', '');
      });
      await _refreshAlertMatches();
    }
  }

  List<Offer> get visibleOffers {
    if (tab != 2) {
      if (storeFilter.isEmpty) return offers;
      return offers.where((offer) => offer.source.trim().toLowerCase() == storeFilter.toLowerCase()).toList();
    }
    final query = favoritesSearch.text.trim().toLowerCase();
    return savedOffers.values
        .where(
          (o) =>
              favorites.contains(o.id) &&
              (query.isEmpty ||
                  '${o.title} ${o.source}'.toLowerCase().contains(query)),
        )
        .toList();
  }

  List<String> get availableCategories {
    final names = knownCategories.toList()..sort();
    return names;
  }

  void _selectCategory(String value) {
    setState(() {
      category = value;
      tab = 0;
    });
    _load();
  }

  Future<void> _refreshAlertMatches() async {
    final ids = await PriceAlerts.matchingOfferIds(offers);
    if (!mounted) return;
    setState(() => matchedOfferIds = ids);
  }

  void _openIntegrations() {
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => IntegrationsScreen(
          onSelectStore: (storeQuery) {
            setState(() {
              search.text = storeQuery;
              category = '';
              storeFilter = '';
              tab = 0;
            });
            _load();
          },
        ),
      ),
    );
  }

  Future<void> _copyOfferCoupon(String code) async {
    await Clipboard.setData(ClipboardData(text: code));
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('Cupom $code copiado. Confira a validade na loja.')),
    );
  }

  Future<void> _openQuickAlertDialog(Offer offer) async {
    final saved = await showDialog<bool>(
      context: context,
      builder: (_) => _QuickPriceAlertDialog(offer: offer),
    );
    if (saved == true && mounted) {
      await _refreshAlertMatches();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: const Text('Alerta salvo neste aparelho.'),
          action: SnackBarAction(
            label: 'Ver buscas',
            onPressed: () => setState(() => tab = 3),
          ),
        ),
      );
    }
  }

  void _openOffer(Offer offer) {
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => OfferDetailScreen(
          offer: offer,
          community: widget.community,
          isFavorite: favorites.contains(offer.id),
          onFavorite: () => _toggleFavorite(offer),
          onCreateAlert: () => _openQuickAlertDialog(offer),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final titles = [
      'Ofertas que valem a pena',
      'Categorias',
      'Salvos',
      'Buscas',
      'Sobre',
    ];
    return PopScope(
      canPop: tab == 0,
      onPopInvokedWithResult: (didPop, result) {
        if (!didPop) setState(() => tab = tab == 3 ? 4 : 0);
      },
      child: Scaffold(
      appBar: AppBar(
        toolbarHeight: 56 * MediaQuery.textScalerOf(context).scale(1).clamp(1.0, 1.8),
        title: Row(
          children: [
            Container(
              width: 38,
              height: 38,
              decoration: BoxDecoration(
                color: RadarPalette.heroDeep,
                borderRadius: BorderRadius.circular(11),
              ),
              child: const Icon(
                Icons.radar_rounded,
                color: RadarPalette.sky,
                size: 23,
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'RADAR PROMO',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w900,
                    letterSpacing: 1.0,
                  ),
                ),
                Text(
                  'BRASIL · OFERTAS',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    letterSpacing: 1.8,
                    color: Theme.of(context).colorScheme.primary,
                  ),
                ),
              ],
            ),
            ),
          ],
        ),
        actions: [
          PopupMenuButton<String>(
            tooltip: 'Minha conta',
            icon: const Icon(Icons.account_circle_outlined),
            onSelected: (section) {
              if (section == 'coupons') {
                Navigator.of(context).push(MaterialPageRoute(builder: (_) => StoresCouponsScreen(
                  offers: offers, onOpen: _openOffer,
                )));
              } else if (section == 'integrations') {
                _openIntegrations();
              } else {
                openCommunity(context, widget.community, section);
              }
            },
            itemBuilder: (_) => const [
              PopupMenuItem(value: 'login', child: Text('Entrar na conta (site seguro)')),
              PopupMenuItem(value: 'account', child: Text('Minha conta (site seguro)')),
              PopupMenuItem(value: 'inbox', child: Text('Avisos da conta (site)')),
              PopupMenuItem(value: 'coupons', child: Text('Cupons e lojas')),
              PopupMenuItem(value: 'integrations', child: Text('Marketplaces e integrações')),
              PopupMenuItem(value: 'submit', child: Text('Enviar oferta para análise')),
            ],
          ),
          IconButton(
            onPressed: _load,
            icon: const Icon(Icons.refresh_rounded),
            tooltip: 'Atualizar ofertas',
          ),
        ],
      ),
      body: SafeArea(
        child: tab == 5
            ? StoresCouponsScreen(offers: offers, onOpen: _openOffer, embedded: true, initialCouponsOnly: true)
            : tab == 4
            ? _about()
            : tab == 3
            ? SavedSearchesScreen(
                loadedOffers: offers,
                onSearch: (query) {
                  setState(() {
                    search.text = query;
                    category = '';
                    tab = 0;
                  });
                  _load();
                },
              )
            : tab == 1
            ? _categories()
            : _feed(titles[tab]),
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: switch (tab) { 5 => 2, 2 => 3, 3 || 4 => 4, _ => tab },
        onDestinationSelected: (v) {
          FocusScope.of(context).unfocus();
          setState(() => tab = [0, 1, 5, 2, 4][v]);
          if (v == 0 || v == 3) { _refreshAlertMatches(); }
        },
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.local_offer_outlined),
            selectedIcon: Icon(Icons.local_offer),
            label: 'Início',
          ),
          NavigationDestination(
            icon: Icon(Icons.grid_view_rounded),
            label: 'Categorias',
          ),
          NavigationDestination(
            icon: Icon(Icons.confirmation_number_outlined),
            selectedIcon: Icon(Icons.confirmation_number),
            label: 'Cupons',
          ),
          NavigationDestination(
            icon: Icon(Icons.bookmark_border),
            selectedIcon: Icon(Icons.bookmark),
            label: 'Favoritos',
          ),
          NavigationDestination(icon: Icon(Icons.person_outline), selectedIcon: Icon(Icons.person), label: 'Perfil'),
        ],
      ),
      ),
    );
  }

  Widget _feed(String heading) {
    final list = visibleOffers;
    return RefreshIndicator(
      onRefresh: () async {
        if (tab != 2) await _load();
      },
      child: CustomScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        slivers: [
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 6),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    heading,
                    style: const TextStyle(
                      fontSize: 19,
                      fontWeight: FontWeight.w900,
                      letterSpacing: -0.2,
                    ),
                  ),
                  const SizedBox(height: 10),
                  if (tab == 2) ...[
                    Card(
                      child: ListTile(
                        leading: const Icon(Icons.cloud_outlined),
                        title: const Text('Favoritos da conta'),
                        subtitle: const Text(
                          'Consulte seus favoritos sincronizados no site seguro. '
                          'Os favoritos abaixo são salvos somente neste aparelho.',
                        ),
                        trailing: const Icon(Icons.open_in_new),
                        onTap: () => openCommunity(context, widget.community, 'account'),
                      ),
                    ),
                    const SizedBox(height: 12),
                  ],
                  TextField(
                    controller: activeSearch,
                    onSubmitted: (_) {
                      if (tab == 2) {
                        setState(() {});
                      } else {
                        _load();
                      }
                    },
                    textInputAction: TextInputAction.search,
                    decoration: InputDecoration(
                      labelText: tab == 2 ? 'Buscar nos favoritos' : 'Buscar produto, loja ou marca',
                      prefixIcon: const Icon(Icons.search),
                      suffixIcon: IconButton(
                        tooltip: 'Limpar busca',
                        onPressed: () {
                          activeSearch.clear();
                          if (tab == 2) {
                            setState(() {});
                          } else {
                            _load();
                          }
                        },
                        icon: const Icon(Icons.close),
                      ),
                      filled: true,
                      fillColor: Theme.of(context).colorScheme.surface,
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(15),
                        borderSide: BorderSide.none,
                      ),
                    ),
                  ),
                  const SizedBox(height: 10),
                  if (tab == 0) ...[
                    SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: SegmentedButton<String>(
                      segments: const [
                        ButtonSegment(value: 'score', label: Text('Destaques')),
                        ButtonSegment(value: 'recent', label: Text('Recentes')),
                        ButtonSegment(value: 'discount', label: Text('Descontos')),
                      ],
                      selected: {sort},
                      onSelectionChanged: (selection) {
                        if (selection.first == sort) return;
                        setState(() => sort = selection.first);
                        _load();
                      },
                      ),
                    ),
                    const SizedBox(height: 8),
                    const Text('Destaques seguem a pontuação do Radar; não representam votos da comunidade.',
                        style: TextStyle(fontSize: 12, )),
                    if (tab == 0 && availableCategories.isNotEmpty) ...[
                      const SizedBox(height: 8),
                      const Text('Filtrar por categoria', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                      const SizedBox(height: 6),
                      SizedBox(
                        height: 52,
                        child: ListView(
                          scrollDirection: Axis.horizontal,
                          children: [
                            Padding(
                              padding: const EdgeInsets.only(right: 7),
                              child: ChoiceChip(
                                label: const Text('Todas'),
                                selected: category.isEmpty,
                                onSelected: (_) => _selectCategory(''),
                              ),
                            ),
                            ...availableCategories.map((name) => Padding(
                              padding: const EdgeInsets.only(right: 7),
                              child: ChoiceChip(
                                label: Text(name),
                                selected: category == name,
                                onSelected: (_) => _selectCategory(name),
                              ),
                            )),
                          ],
                        ),
                      ),
                    ],
                    const SizedBox(height: 10),
                    if (offers.isNotEmpty) ...[
                    ExpansionTile(
                      tilePadding: EdgeInsets.zero,
                      title: const Text('Atalhos de busca'),
                      subtitle: const Text('Sugestões de produtos e lojas'),
                      expandedCrossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                    const Text('Sugestões de busca', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 6),
                    SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: Row(
                        children: [
                          for (final term in defaultTrendingSearches)
                            Padding(
                              padding: const EdgeInsets.only(right: 7),
                              child: ActionChip(
                                label: Text(term),
                                onPressed: () {
                                  search.text = term;
                                  _load();
                                },
                              ),
                            ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 10),
                    const Text('Buscar por loja', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 6),
                    SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: Row(
                        children: [
                          for (final store in featuredStores)
                            Padding(
                              padding: const EdgeInsets.only(right: 8),
                              child: Material(
                                color: store.bgColor,
                                borderRadius: BorderRadius.circular(12),
                                child: InkWell(
                                  borderRadius: BorderRadius.circular(12),
                                  onTap: () {
                                    search.text = store.queryTerm;
                                    _load();
                                  },
                                  child: ConstrainedBox(
                                    constraints: const BoxConstraints(minHeight: 48),
                                    child: Padding(
                                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                                      child: Column(
                                        mainAxisSize: MainAxisSize.min,
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        mainAxisAlignment: MainAxisAlignment.center,
                                        children: [
                                          Text(
                                            store.name,
                                            style: TextStyle(
                                              color: store.textColor,
                                              fontSize: 13,
                                              fontWeight: FontWeight.w800,
                                            ),
                                          ),
                                          Text(
                                            store.modeLabel,
                                            style: TextStyle(
                                              color: store.textColor,
                                              fontSize: 11,
                                              fontWeight: FontWeight.w600,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 10),
                      ],
                    ),
                    ],
                  ],
                  if (tab == 0 && offers.isNotEmpty) ...[
                    DropdownButtonFormField<String>(
                      initialValue: storeFilter.isEmpty || knownStores.contains(storeFilter) || offers.any((offer) => offer.source.trim() == storeFilter) ? storeFilter : '',
                      isExpanded: true,
                      decoration: const InputDecoration(labelText: 'Loja (ofertas carregadas)', border: OutlineInputBorder()),
                      items: [
                        const DropdownMenuItem(value: '', child: Text('Todas as lojas')),
                        ...(({...knownStores, ...offers.map((o) => o.source.trim()).where((v) => v.isNotEmpty)}.toList())..sort())
                            .map((name) => DropdownMenuItem(value: name, child: Text(name, overflow: TextOverflow.ellipsis))),
                      ],
                      onChanged: (value) => setState(() => storeFilter = value ?? ''),
                    ),
                    const SizedBox(height: 10),
                  ],
                  if (error != null && offers.isNotEmpty && tab != 2)
                    Text(showingCachedOffers
                        ? 'Servidor indisponível. Exibindo ofertas consultadas anteriormente; preços e disponibilidade podem estar desatualizados. ${error!}'
                        : error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                          tab != 2 && error != null && offers.isEmpty
                              ? 'Ofertas indisponíveis'
                              : '${tab == 2 ? list.length : total} ofertas encontradas',
                          style: const TextStyle(
                            fontSize: 12,
                          ),
                      ),
                      if (tab != 2 && tab != 0)
                        DropdownButton<String>(
                          isExpanded: true,
                          value: sort,
                          underline: const SizedBox(),
                          items: const [
                            DropdownMenuItem(
                              value: 'recent',
                              child: Text('Mais recentes', maxLines: 1, overflow: TextOverflow.ellipsis),
                            ),
                            DropdownMenuItem(
                              value: 'discount',
                              child: Text('Maior desconto', maxLines: 1, overflow: TextOverflow.ellipsis),
                            ),
                            DropdownMenuItem(
                              value: 'score',
                              child: Text('Destaques Radar', maxLines: 1, overflow: TextOverflow.ellipsis),
                            ),
                          ],
                          onChanged: (v) {
                            if (v != null) setState(() => sort = v);
                            _load();
                          },
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          if (tab != 2 && loading && offers.isEmpty)
            const SliverFillRemaining(
              child: Center(child: CircularProgressIndicator()),
            )
          else if (tab != 2 && error != null && offers.isEmpty)
            SliverFillRemaining(hasScrollBody: false, child: _errorState())
          else if (list.isEmpty)
            SliverFillRemaining(
              hasScrollBody: false,
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  _emptyState(tab == 2
                      ? 'Você ainda não salvou ofertas.'
                      : storeFilter.isNotEmpty
                          ? 'Nenhuma oferta desta loja nas páginas carregadas.'
                          : 'Nenhuma oferta encontrada agora.'),
                  if (tab != 2 && hasMore)
                    TextButton(
                      onPressed: loadingMore ? null : () => _load(reset: false),
                      child: Text(loadingMore ? 'Carregando...' : 'Buscar nas próximas páginas'),
                    ),
                  if (tab != 2 && storeFilter.isNotEmpty)
                    TextButton(
                      onPressed: () => setState(() => storeFilter = ''),
                      child: const Text('Limpar filtro de loja'),
                    ),
                ],
              ),
            )
          else
            SliverPadding(
              padding: const EdgeInsets.fromLTRB(14, 4, 14, 20),
              sliver: SliverList(
                delegate: SliverChildBuilderDelegate((context, index) {
                  if (index == list.length) {
                    return loadingMore
                        ? const Center(child: CircularProgressIndicator())
                        : TextButton(
                            onPressed: () => _load(reset: false),
                            child: const Text('Carregar mais ofertas'),
                          );
                  }
                  final offer = list[index];
                  return OfferCard(
                    offer: offer,
                    favorite: favorites.contains(offer.id),
                    matchesAlert: matchedOfferIds.contains(offer.id),
                    onFavorite: () => _toggleFavorite(offer),
                    onCreateAlert: () => _openQuickAlertDialog(offer),
                    onCopyCoupon: offer.couponCode.isNotEmpty
                        ? () => _copyOfferCoupon(offer.couponCode)
                        : null,
                    onTap: () => _openOffer(offer),
                  );
                }, childCount: list.length + (tab != 2 && hasMore ? 1 : 0)),
              ),
            ),
        ],
      ),
    );
  }

  IconData _categoryIcon(String name) {
    final lower = name.toLowerCase();
    if (lower.contains('alimento') || lower.contains('bebida')) {
      return Icons.restaurant_rounded;
    }
    if (lower.contains('auto') || lower.contains('moto')) {
      return Icons.directions_car_rounded;
    }
    if (lower.contains('bebê') || lower.contains('bebe') || lower.contains('criança')) {
      return Icons.child_care_rounded;
    }
    if (lower.contains('casa') || lower.contains('lar')) {
      return Icons.home_rounded;
    }
    if (lower.contains('esporte') || lower.contains('lazer')) {
      return Icons.fitness_center_rounded;
    }
    if (lower.contains('game')) {
      return Icons.sports_esports_rounded;
    }
    if (lower.contains('moda') || lower.contains('beleza')) {
      return Icons.checkroom_rounded;
    }
    if (lower.contains('pet')) {
      return Icons.pets_rounded;
    }
    if (lower.contains('importado')) {
      return Icons.public_rounded;
    }
    if (lower.contains('tecnologia')) {
      return Icons.devices_rounded;
    }
    return Icons.category_outlined;
  }

  Color _categoryBgColor(String name) {
    final lower = name.toLowerCase();
    if (lower.contains('alimento') || lower.contains('bebida')) {
      return const Color(0xFFFFFBEB);
    }
    if (lower.contains('auto') || lower.contains('moto')) {
      return const Color(0xFFF1F5F9);
    }
    if (lower.contains('bebê') || lower.contains('bebe') || lower.contains('criança')) {
      return const Color(0xFFF0F9FF);
    }
    if (lower.contains('casa') || lower.contains('lar')) {
      return const Color(0xFFF0FDFA);
    }
    if (lower.contains('esporte') || lower.contains('lazer')) {
      return const Color(0xFFECFDF5);
    }
    if (lower.contains('game')) {
      return const Color(0xFFF5F3FF);
    }
    if (lower.contains('moda') || lower.contains('beleza')) {
      return const Color(0xFFFFF1F2);
    }
    if (lower.contains('pet')) {
      return const Color(0xFFFFF7ED);
    }
    if (lower.contains('importado')) {
      return const Color(0xFFECFEFF);
    }
    if (lower.contains('tecnologia')) {
      return const Color(0xFFE6F0FF);
    }
    return RadarPalette.categoryTint;
  }

  Color _categoryIconColor(String name) {
    final lower = name.toLowerCase();
    if (lower.contains('alimento') || lower.contains('bebida')) {
      return const Color(0xFFD97706);
    }
    if (lower.contains('auto') || lower.contains('moto')) {
      return const Color(0xFF334155);
    }
    if (lower.contains('bebê') || lower.contains('bebe') || lower.contains('criança')) {
      return const Color(0xFF0284C7);
    }
    if (lower.contains('casa') || lower.contains('lar')) {
      return const Color(0xFF0D9488);
    }
    if (lower.contains('esporte') || lower.contains('lazer')) {
      return const Color(0xFF059669);
    }
    if (lower.contains('game')) {
      return const Color(0xFF7C3AED);
    }
    if (lower.contains('moda') || lower.contains('beleza')) {
      return const Color(0xFFE11D48);
    }
    if (lower.contains('pet')) {
      return const Color(0xFFEA580C);
    }
    if (lower.contains('importado')) {
      return const Color(0xFF0891B2);
    }
    if (lower.contains('tecnologia')) {
      return const Color(0xFF1769E0);
    }
    return RadarPalette.brandShade;
  }

  Widget _categories() {
    final categories = availableCategories;
    return ListView(
      padding: const EdgeInsets.all(18),
      children: [
        const Text(
          'Explore por categoria',
          style: TextStyle(
            fontSize: 23,
            fontWeight: FontWeight.w900,
            ),
        ),
        const SizedBox(height: 8),
        Text(catalogAvailable
          ? 'Categorias do catálogo do Radar. As ofertas disponíveis podem variar.'
          : 'Categorias das ofertas carregadas. Escolha uma para filtrar.'),
        if (catalogError != null) Text(catalogError!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
        if (catalogHasMore || catalogError != null)
          TextButton(onPressed: catalogLoading ? null : _loadCatalog,
            child: Text(catalogLoading ? 'Carregando catálogo...' : 'Carregar catálogo de categorias')),
        const SizedBox(height: 18),
        if (categories.isEmpty)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 24),
            child: Text('As categorias aparecerão quando as ofertas forem carregadas. Se o servidor estiver indisponível, tente novamente mais tarde.'),
          ),
        ...categories.map(
          (c) => Card(
            child: ListTile(
              leading: CircleAvatar(
                backgroundColor: _categoryBgColor(c),
                child: Icon(_categoryIcon(c), color: _categoryIconColor(c)),
              ),
              title: Text(
                c,
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
              trailing: const Icon(Icons.chevron_right),
              onTap: () {
                setState(() {
                  category = c;
                  tab = 0;
                });
                _load();
              },
            ),
          ),
        ),
        TextButton(
          onPressed: () {
            setState(() {
              category = '';
              tab = 0;
            });
            _load();
          },
          child: const Text('Ver todas as ofertas'),
        ),
      ],
    );
  }

  Widget _about() => ListView(
    padding: const EdgeInsets.all(22),
    children: [
      Text('Seu perfil', style: Theme.of(context).textTheme.headlineSmall),
      const SizedBox(height: 16),
      Card(child: ListTile(
        leading: const Icon(Icons.account_circle_outlined),
        title: const Text('Entrar ou gerenciar minha conta'),
        subtitle: const Text('A sessão e os dados da conta ficam no site seguro.'),
        trailing: const Icon(Icons.open_in_new),
        onTap: () => openCommunity(context, widget.community, 'account'),
      )),
      ListTile(
        leading: const Icon(Icons.manage_search),
        title: const Text('Buscas salvas e alertas'),
        subtitle: const Text('Preços desejados e avisos locais neste aparelho'),
        trailing: const Icon(Icons.chevron_right),
        onTap: () => setState(() => tab = 3),
      ),
      ListTile(
        leading: const Icon(Icons.notifications_outlined),
        title: const Text('Notificações da conta'),
        trailing: const Icon(Icons.open_in_new),
        onTap: () => openCommunity(context, widget.community, 'inbox'),
      ),
      const SizedBox(height: 24),

      const Text(
        'Ofertas com origem rastreável',
        style: TextStyle(
          fontSize: 24,
          fontWeight: FontWeight.w900,
          ),
      ),
      const SizedBox(height: 12),
      const Text(
        'As ofertas são recebidas pelas APIs do Radar Promo Brasil. O aplicativo organiza, filtra e exibe os dados recebidos, preservando os links de afiliado e seus parâmetros de rastreamento.',
      ),
      const SizedBox(height: 18),
      _infoTile(
        Icons.verified_outlined,
        'Confira na loja',
        'Preços e disponibilidade podem mudar. Confirme o valor final antes de comprar.',
      ),
      _infoTile(
        Icons.link,
        'Links de afiliados',
        'Alguns links podem gerar comissão de afiliado. Confira as condições da oferta na loja.',
      ),
      _infoTile(
        Icons.bookmark_outline,
        'Seus salvos',
        'Favoritos desta versão ficam armazenados localmente neste aparelho.',
      ),
      const SizedBox(height: 16),
      ListTile(
        leading: const Icon(Icons.storefront_outlined),
        title: const Text('Lojas e cupons das ofertas carregadas'),
        subtitle: const Text('Catálogo parcial; consulte validade na loja'),
        trailing: const Icon(Icons.chevron_right),
        onTap: () => Navigator.of(context).push(
          MaterialPageRoute(builder: (_) => StoresCouponsScreen(
            offers: offers,
            onOpen: (offer) => _openOffer(offer),
          )),
        ),
      ),
      ListTile(
        leading: const Icon(Icons.hub_outlined),
        title: const Text('Marketplaces e integrações'),
        subtitle: const Text('Referências do projeto; conexão não validada no app'),
        trailing: const Icon(Icons.chevron_right),
        onTap: _openIntegrations,
      ),
      ListTile(
        leading: const Icon(Icons.settings_outlined),
        title: const Text('Preferências e dados locais'),
        trailing: const Icon(Icons.chevron_right),
        onTap: () async {
          await Navigator.of(
            context,
          ).push(MaterialPageRoute(builder: (_) => const PreferencesScreen()));
          await _loadFavorites();
          await _refreshAlertMatches();
        },
      ),
      ListTile(
        leading: const Icon(Icons.privacy_tip_outlined),
        title: const Text('Privacidade'),
        trailing: const Icon(Icons.chevron_right),
        onTap: () => Navigator.of(
          context,
        ).push(MaterialPageRoute(builder: (_) => const PrivacyScreen())),
      ),
      const InstalledAppVersion(),
    ],
  );

  Widget _infoTile(IconData icon, String title, String body) => Card(
    child: ListTile(
      leading: Icon(icon, color: Theme.of(context).colorScheme.primary),
      title: Text(title, style: const TextStyle(fontWeight: FontWeight.bold)),
      subtitle: Text(body),
    ),
  );

  Widget _errorState() => Center(
    child: Padding(
      padding: const EdgeInsets.all(28),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(
            Icons.cloud_off_outlined,
            size: 48,
            color: Theme.of(context).colorScheme.onSurfaceVariant,
          ),
          const SizedBox(height: 12),
          const Text(
            'Não conseguimos carregar as ofertas',
            style: TextStyle(fontWeight: FontWeight.bold, fontSize: 17),
          ),
          const SizedBox(height: 6),
          Text(
            error ?? 'Tente novamente.',
            textAlign: TextAlign.center,
            style: const TextStyle(),
          ),
          const SizedBox(height: 12),
          FilledButton(onPressed: _load, child: const Text('Tentar novamente')),
        ],
      ),
    ),
  );

  Widget _emptyState(String message) => Center(
    child: Padding(
      padding: const EdgeInsets.all(30),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(
            Icons.local_offer_outlined,
            size: 48,
            color: Theme.of(context).colorScheme.onSurfaceVariant,
          ),
          const SizedBox(height: 12),
          Text(
            message,
            textAlign: TextAlign.center,
            style: const TextStyle(),
          ),
        ],
      ),
    ),
  );
}

class OfferCard extends StatelessWidget {
  const OfferCard({
    super.key,
    required this.offer,
    required this.favorite,
    required this.onFavorite,
    required this.onTap,
    this.matchesAlert = false,
    this.onCreateAlert,
    this.onCopyCoupon,
  });
  final Offer offer;
  final bool favorite;
  final VoidCallback onFavorite;
  final VoidCallback onTap;
  final bool matchesAlert;
  final VoidCallback? onCreateAlert;
  final VoidCallback? onCopyCoupon;

  @override
  Widget build(BuildContext context) {
    final money = NumberFormat.currency(locale: 'pt_BR', symbol: 'R\$');
    final relativeTime = formatRelativeOfferTime(offer.createdAt);
    final sourceLine = relativeTime.isEmpty
        ? offer.source
        : (offer.source.isEmpty ? relativeTime : '${offer.source} · $relativeTime');
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (matchesAlert) ...[
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  margin: const EdgeInsets.only(bottom: 10),
                  decoration: BoxDecoration(
                    color: RadarPalette.savingTint,
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Row(
                    children: [
                      Icon(
                        Icons.notifications_active_rounded,
                        size: 16,
                        color: RadarPalette.savingInk,
                      ),
                      SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          'Corresponde ao seu alerta de preço salvo',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w800,
                            color: RadarPalette.savingInk,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SizedBox(
                    width: MediaQuery.sizeOf(context).width < 360 ? 84 : 112,
                    height: 118,
                    child: OfferImage(offer: offer),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        SizedBox(
                          width: double.infinity,
                          child: Wrap(
                            alignment: WrapAlignment.spaceBetween,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            spacing: 4,
                            runSpacing: 4,
                            children: [
                              if (offer.hasPrice && offer.savingsPercent > 0)
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 7,
                                    vertical: 4,
                                  ),
                                  decoration: BoxDecoration(
                                    color: RadarPalette.savingTint,
                                    borderRadius: BorderRadius.circular(7),
                                  ),
                                  child: Text(
                                    '-${offer.savingsPercent}%',
                                    style: const TextStyle(
                                      color: RadarPalette.savingInk,
                                      fontWeight: FontWeight.w900,
                                      fontSize: 12,
                                    ),
                                  ),
                                )
                              else
                                const SizedBox.shrink(),
                              Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  if (onCreateAlert != null)
                                    IconButton(
                                      onPressed: onCreateAlert,
                                      tooltip: 'Criar alerta de preço',
                                      constraints: const BoxConstraints(
                                        minWidth: 48,
                                        minHeight: 48,
                                      ),
                                      icon: Icon(
                                        Icons.notifications_active_outlined,
                                        color: Theme.of(context).colorScheme.primary,
                                      ),
                                    ),
                                  IconButton(
                                    onPressed: onFavorite,
                                    tooltip: favorite ? 'Remover dos favoritos' : 'Salvar oferta',
                                    constraints: const BoxConstraints(
                                      minWidth: 48,
                                      minHeight: 48,
                                    ),
                                    icon: Icon(
                                      favorite ? Icons.bookmark : Icons.bookmark_border,
                                      color: Theme.of(context).colorScheme.primary,
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 5),
                        Text(
                          offer.title,
                          maxLines: 3,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            fontWeight: FontWeight.w700,
                            fontSize: 14,
                            height: 1.25,
                          ),
                        ),
                        if (offer.couponCode.isNotEmpty) ...[
                          const SizedBox(height: 7),
                          if (onCopyCoupon != null)
                            Semantics(
                              button: true,
                              label: 'Copiar cupom ${offer.couponCode}',
                              child: Material(
                                color: RadarPalette.savingTint,
                                borderRadius: BorderRadius.circular(7),
                                child: InkWell(
                                  borderRadius: BorderRadius.circular(7),
                                  onTap: onCopyCoupon,
                                  child: ConstrainedBox(
                                    constraints: const BoxConstraints(
                                      minWidth: 48,
                                      minHeight: 48,
                                    ),
                                    child: Padding(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 8,
                                        vertical: 6,
                                      ),
                                      child: Row(
                                        mainAxisSize: MainAxisSize.min,
                                        children: [
                                          const Icon(
                                            Icons.confirmation_number_outlined,
                                            size: 14,
                                            color: RadarPalette.savingInk,
                                          ),
                                          const SizedBox(width: 4),
                                          Flexible(
                                            child: Text(
                                              'Cupom ${offer.couponCode}',
                                              maxLines: 1,
                                              overflow: TextOverflow.ellipsis,
                                              style: const TextStyle(
                                                fontSize: 12,
                                                fontWeight: FontWeight.w800,
                                                color: RadarPalette.savingInk,
                                              ),
                                            ),
                                          ),
                                          const SizedBox(width: 4),
                                          const Icon(
                                            Icons.copy_rounded,
                                            size: 13,
                                            color: RadarPalette.savingInk,
                                          ),
                                        ],
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            )
                          else
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 7,
                                vertical: 4,
                              ),
                              decoration: BoxDecoration(
                                color: RadarPalette.savingTint,
                                borderRadius: BorderRadius.circular(7),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  const Icon(
                                    Icons.confirmation_number_outlined,
                                    size: 13,
                                    color: RadarPalette.savingInk,
                                  ),
                                  const SizedBox(width: 4),
                                  Flexible(
                                    child: Text(
                                      'Cupom ${offer.couponCode}',
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: const TextStyle(
                                        fontSize: 12,
                                        fontWeight: FontWeight.w800,
                                        color: RadarPalette.savingInk,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                        ],
                        const SizedBox(height: 7),
                        Text(
                          offer.hasPrice ? money.format(offer.currentPrice) : 'Preço indisponível',
                          style: const TextStyle(
                            fontSize: 19,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                        if (offer.savingsAmount > 0)
                          Text(
                            'Economize ${money.format(offer.savingsAmount)}',
                            style: TextStyle(
                              color: Theme.of(context).colorScheme.primary,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        if (offer.hasPrice && offer.originalPrice > offer.currentPrice)
                          Text(
                            money.format(offer.originalPrice),
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w600,
                              color: Theme.of(context).colorScheme.onSurface,
                              decoration: TextDecoration.lineThrough,
                            ),
                          ),
                        const SizedBox(height: 5),
                        Text(
                          sourceLine,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 12),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

typedef OfferOpener = Future<bool> Function(Uri uri, LaunchMode mode);

class OfferDetailScreen extends StatefulWidget {
  const OfferDetailScreen({
    super.key,
    required this.offer,
    required this.isFavorite,
    required this.onFavorite,
    this.community = const CommunityLinks(),
    this.offerOpener,
    this.onCreateAlert,
  });
  final Offer offer;
  final bool isFavorite;
  final VoidCallback onFavorite;
  final CommunityLinks community;
  final OfferOpener? offerOpener;
  final VoidCallback? onCreateAlert;

  @override
  State<OfferDetailScreen> createState() => _OfferDetailScreenState();
}

class _OfferDetailScreenState extends State<OfferDetailScreen> {
  late bool isFavorite = widget.isFavorite;
  bool opening = false;
  Offer get offer => widget.offer;

  void _message(String text) =>
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));

  @override
  Widget build(BuildContext context) {
    final money = NumberFormat.currency(locale: 'pt_BR', symbol: 'R\$');
    return Scaffold(
      appBar: AppBar(
        title: const Text('Detalhes da oferta'),
        toolbarHeight: RadarLayout.toolbarHeight(context),
        actions: [
          IconButton(
            tooltip: isFavorite ? 'Remover dos favoritos' : 'Salvar oferta',
            onPressed: () {
              widget.onFavorite();
              setState(() => isFavorite = !isFavorite);
            },
            icon: Icon(isFavorite ? Icons.bookmark : Icons.bookmark_border),
          ),
        ],
      ),
      bottomNavigationBar: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(18, 8, 18, 12),
          child:
          FilledButton.icon(
            style: FilledButton.styleFrom(
              backgroundColor: Theme.of(context).colorScheme.primary,
              foregroundColor: Theme.of(context).colorScheme.onPrimary,
              padding: const EdgeInsets.symmetric(vertical: 16),
            ),
            onPressed: offer.hasValidLink && !opening
                ? () async {
                    setState(() => opening = true);
                    try {
                      final uri = Uri.parse(offer.affiliateUrl);
                      final opened = await (widget.offerOpener?.call(uri, LaunchMode.externalApplication)
                        ?? launchUrl(uri, mode: LaunchMode.externalApplication));
                      if (!opened && mounted) {
                        _message(
                          'Não foi possível abrir a loja. Copie o link e tente no navegador.',
                        );
                      }
                    } catch (_) {
                      if (mounted) _message('Não foi possível abrir a loja.');
                    } finally {
                      if (mounted) setState(() => opening = false);
                    }
                  }
                : null,
            icon: const Icon(Icons.open_in_new),
            label: Text(opening ? 'ABRINDO LOJA...' : 'IR PARA A OFERTA'),
          ),
        ),
      ),
      body: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          SizedBox(height: 250, child: OfferImage(offer: offer)),
          const SizedBox(height: 18),
          if (offer.hasPrice && offer.savingsPercent > 0)
            Align(
              alignment: Alignment.centerLeft,
              child: Chip(
                label: Text('${offer.savingsPercent}% de desconto'),
                labelStyle: const TextStyle(color: RadarPalette.savingInk, fontWeight: FontWeight.w700),
                backgroundColor: RadarPalette.savingTint,
              ),
            ),
          Text(
            offer.title,
            style: const TextStyle(
              fontSize: 22,
              fontWeight: FontWeight.w900,
              ),
          ),
          const SizedBox(height: 14),
          Text(
            offer.hasPrice ? money.format(offer.currentPrice) : 'Preço indisponível',
            style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w900),
          ),
          if (offer.hasPrice && offer.originalPrice > offer.currentPrice)
            Text(
              'Antes ${money.format(offer.originalPrice)}',
              style: TextStyle(
                color: Theme.of(context).colorScheme.onSurface,
                fontSize: 16,
                fontWeight: FontWeight.w600,
                decoration: TextDecoration.lineThrough,
              ),
            ),
          if (offer.savingsAmount > 0)
            Text('Economize ${money.format(offer.savingsAmount)}', style: const TextStyle(fontWeight: FontWeight.w700)),
          const SizedBox(height: 14),
          _detailLine('Loja / origem', offer.source),
          if (offer.category.isNotEmpty)
            _detailLine('Categoria', offer.category),
          if (offer.couponCode.isNotEmpty)
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text('Cupom: ${offer.couponCode}'),
              trailing: IconButton(
                tooltip: 'Copiar cupom',
                icon: const Icon(Icons.copy),
                onPressed: () async {
                  await Clipboard.setData(
                    ClipboardData(text: offer.couponCode),
                  );
                  if (mounted) _message('Cupom copiado.');
                },
              ),
            ),
          OutlinedButton.icon(
            icon: const Icon(Icons.copy),
            label: const Text('Copiar link da oferta'),
            onPressed: () async {
              if (!offer.hasValidLink) {
                _message('Link da oferta indisponível.');
                return;
              }
              await Clipboard.setData(ClipboardData(text: offer.affiliateUrl));
              if (mounted) _message('Link copiado para compartilhar.');
            },
          ),
          if (widget.onCreateAlert != null)
            OutlinedButton.icon(
              icon: const Icon(Icons.notifications_active_outlined),
              label: const Text('Criar alerta de preço'),
              onPressed: widget.onCreateAlert,
            ),
          OutlinedButton.icon(
            icon: const Icon(Icons.cloud_upload_outlined),
            label: const Text('Salvar ou remover dos favoritos da conta'),
            onPressed: () => openCommunity(
              context, widget.community, 'offer', offerId: offer.id,
            ),
          ),
          OutlinedButton.icon(
            icon: const Icon(Icons.forum_outlined),
            label: const Text('Votos e comentários'),
            onPressed: () => openCommunity(
              context, widget.community, 'offer', offerId: offer.id,
            ),
          ),
          const Text(
            'Na página segura, entre na sua conta e use “Salvar na conta” ou '
            '“Remover da conta”. Os favoritos do ícone acima continuam '
            'salvos somente neste aparelho.',
          ),
          _detailLine(
            'Oferta recebida em',
            offer.createdAt == null
                ? 'Data indisponível'
                : DateFormat('dd/MM/yyyy HH:mm').format(offer.createdAt!.toLocal()),
          ),
          const SizedBox(height: 24),
          const SizedBox(height: 10),
          const Text(
            'Preço e disponibilidade podem mudar na loja. Confirme as condições antes de comprar.',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 12),
          ),
        ],
      ),
    );
  }

  Widget _detailLine(String label, String value) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 7),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          width: 120,
          child: Text(
            label,
            style: const TextStyle(fontSize: 12),
          ),
        ),
        Expanded(
          child: Text(
            value,
            style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 12),
          ),
        ),
      ],
    ),
  );
}

Future<void> openCommunity(
  BuildContext context, CommunityLinks links, String section, {String? offerId}
) async {
  try {
    final opened = await links.open(section, offerId: offerId);
    if (opened || !context.mounted) return;
  } catch (_) {
    if (!context.mounted) return;
  }
  if (context.mounted) {
    ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
      content: Text('Não foi possível abrir sua conta. Verifique o navegador e tente novamente.'),
    ));
  }
}

class _QuickPriceAlertDialog extends StatefulWidget {
  const _QuickPriceAlertDialog({required this.offer});

  final Offer offer;

  @override
  State<_QuickPriceAlertDialog> createState() => _QuickPriceAlertDialogState();
}

class _QuickPriceAlertDialogState extends State<_QuickPriceAlertDialog> {
  late final TextEditingController _termController;
  late final TextEditingController _priceController;
  late String _selectedStore;
  String? _validationError;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    final rawTitle = widget.offer.title.trim();
    _termController = TextEditingController(
      text: rawTitle.length > 60 ? rawTitle.substring(0, 60).trim() : rawTitle,
    );
    _priceController = TextEditingController(
      text: widget.offer.hasPrice
          ? (widget.offer.currentPrice * 0.9).toStringAsFixed(2).replaceAll('.', ',')
          : '',
    );
    final normalizedSource = widget.offer.source.trim().toLowerCase();
    _selectedStore = allDirectoryStores.firstWhere(
      (store) =>
          normalizedSource.isNotEmpty &&
          (store.toLowerCase() == normalizedSource ||
              normalizedSource.contains(store.toLowerCase())),
      orElse: () => '',
    );
  }

  @override
  void dispose() {
    _termController.dispose();
    _priceController.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final term = _termController.text.trim();
    if (term.isEmpty) {
      setState(() => _validationError = 'Informe o produto ou termo desejado.');
      return;
    }
    final rawPrice = _priceController.text.trim();
    double? maxPrice;
    if (rawPrice.isNotEmpty) {
      maxPrice = parseBrazilianPrice(rawPrice);
      if (maxPrice == null || maxPrice > 1000000) {
        setState(() => _validationError = 'Informe um preço válido até R\$ 1.000.000,00 (ex.: 1.299,90).');
        return;
      }
    }

    if (maxPrice == null) {
      setState(() => _validationError = 'Informe o preço máximo para ativar o alerta.');
      return;
    }
    setState(() {
      _saving = true;
      _validationError = null;
    });

    try {
    final prefs = await SharedPreferences.getInstance();
    final searches = prefs.getStringList('saved_searches') ?? <String>[];
    if (!searches.contains(term)) {
      searches.insert(0, term);
      await prefs.setStringList('saved_searches', searches);
    }

    {
      Map<String, dynamic> limits;
      try {
        final decoded = jsonDecode(prefs.getString('saved_search_target_prices') ?? '{}');
        limits = decoded is Map<String, dynamic> ? decoded : {};
      } catch (_) {
        limits = {};
      }
      limits[term] = maxPrice;
      await prefs.setString('saved_search_target_prices', jsonEncode(limits));
    }

    Map<String, dynamic> stores;
    try {
      final decoded = jsonDecode(prefs.getString('saved_search_stores') ?? '{}');
      stores = decoded is Map<String, dynamic> ? decoded : {};
    } catch (_) {
      stores = {};
    }
    if (_selectedStore.isNotEmpty) {
      stores[term] = _selectedStore;
    } else {
      stores.remove(term);
    }
    await prefs.setString('saved_search_stores', jsonEncode(stores));

    final muted = prefs.getStringList('saved_search_muted') ?? <String>[];
    await prefs.setStringList('saved_search_muted', muted.where((value) => value != term).toList());
    if (!mounted) return;
    Navigator.of(context).pop(true);
    } catch (_) {
      if (mounted) {
        setState(() {
          _saving = false;
          _validationError = 'Não foi possível salvar. Tente novamente.';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Criar alerta de preço'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'O alerta é verificado localmente sempre que você abrir ou atualizar o aplicativo.',
              style: TextStyle(fontSize: 12),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _termController,
              maxLength: 120,
              decoration: const InputDecoration(
                labelText: 'Produto ou palavra-chave',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _priceController,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              decoration: const InputDecoration(
                labelText: 'Preço máximo desejado (R\$)',
                hintText: 'Ex.: 499,90',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              initialValue: _selectedStore,
              isExpanded: true,
              decoration: const InputDecoration(
                labelText: 'Loja preferida (opcional)',
                border: OutlineInputBorder(),
              ),
              items: [
                const DropdownMenuItem(value: '', child: Text('Qualquer loja')),
                ...allDirectoryStores.map(
                  (store) => DropdownMenuItem(
                    value: store,
                    child: Text(store, overflow: TextOverflow.ellipsis),
                  ),
                ),
              ],
              onChanged: (value) => setState(() => _selectedStore = value ?? ''),
            ),
            if (_validationError != null) ...[
              const SizedBox(height: 8),
              Text(
                _validationError!,
                style: TextStyle(
                  fontSize: 12,
                  color: Theme.of(context).colorScheme.error,
                ),
              ),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.of(context).pop(false),
          child: const Text('Cancelar'),
        ),
        FilledButton(
          onPressed: _saving ? null : _save,
          child: Text(_saving ? 'Salvando...' : 'Salvar alerta'),
        ),
      ],
    );
  }
}
