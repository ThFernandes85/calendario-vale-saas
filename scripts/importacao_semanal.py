# Importação semanal -- colunas achadas pelo CABEÇALHO (o layout muda de semana pra semana/aba pra aba).
# Uso (na raiz do repo):  python scripts/importacao_semanal.py Programação_Sodexo_Semana_NN.xlsx . NN
# Requer: pip install openpyxl
import sys, re, datetime, unicodedata
import openpyxl

SRC, OUT, SEM = sys.argv[1], sys.argv[2], sys.argv[3]
wb = openpyxl.load_workbook(SRC, data_only=True)
DIAS = ['Segunda', 'Terca', 'Quarta', 'Quinta', 'Sexta']

def norm(s):
    return unicodedata.normalize('NFD', str(s)).encode('ascii', 'ignore').decode().lower().strip()

def tag_from(local):
    segs = [s.strip() for s in str(local).split('-')]
    for s in segs:
        if s.upper().startswith('MBR_'):
            return s[4:]
    if str(local).upper().endswith('BALAN_APIA'):
        return 'BALAN_APIA'
    # sufixo de correia sem MBR_ (ex: ...-12TC10A-19ER): a tag é o segmento anterior
    if len(segs) > 1 and re.fullmatch(r'\d{2}ER', segs[-1], re.I):
        return segs[-2]
    return segs[-1]

for dia in DIAS:
    name = next((n for n in wb.sheetnames if norm(n).startswith(norm(dia))), None)
    if not name:
        print(f'## {dia}: aba não encontrada'); continue
    ws = wb[name]
    grid = list(ws.iter_rows(min_row=1, max_row=ws.max_row, max_col=20, values_only=True))
    # data: primeiro datetime nas 2 primeiras linhas
    d = None
    for r in grid[:2]:
        for c in r[:6]:
            if isinstance(c, (datetime.datetime, datetime.date)):
                d = c; break
        if d: break
    dstr = d.strftime('%d/%m/%Y') if d else '??'
    # cabeçalho: linha com 'LOCAL'
    hi = next((i for i, r in enumerate(grid) if any(norm(c) == 'local' for c in r if c is not None)), None)
    if hi is None:
        print(f'## {dia}: cabeçalho LOCAL não encontrado'); continue
    h = [norm(c) if c is not None else '' for c in grid[hi]]
    cL = h.index('local')
    cO = h.index('om') if 'om' in h else cL + 1
    cD = next((i for i, x in enumerate(h) if x.startswith('descri') and i > cL), None)
    cH = next((i for i, x in enumerate(h) if x == 'hh' and i > cL and i <= cL + 8), None)
    print(f'## {dia} ({name}) {dstr} | cabeçalho linha {hi+1}: LOCAL=col{cL+1} OM=col{cO+1} DESC=col{(cD or -1)+1} HH=col{(cH or -1)+1}')
    rows, excl = [], []
    for r in grid[hi + 1:]:
        local = r[cL]; om = r[cO]; desc = r[cD] if cD is not None else None; hh = r[cH] if cH is not None else None
        if local is None and om is None:
            continue
        oms = str(om).strip() if om is not None else ''
        if isinstance(om, float) and om.is_integer():
            oms = str(int(om))
        rep = re.fullmatch(r'(?:REPETIR|OM)\s*(\d{6,})', oms, re.I)
        if rep:
            oms = rep.group(1)
        m = re.search(r'\d{10,}', oms) if oms and not re.fullmatch(r'\d{6,}', oms) else None
        if not re.fullmatch(r'\d{6,}', oms):
            if oms and oms.upper() not in ('OM', 'NONE', 'NA', 'N/A'):
                excl.append((local, om, desc, 'OM não numérica'))
            continue
        if not local or '-' not in str(local):
            excl.append((local, oms, desc, 'LOCAL sem hífen')); continue
        if isinstance(hh, float): hh = round(hh, 2)
        rows.append((tag_from(local), oms, dstr, hh, (str(desc) if desc else '').strip().replace('\n', ' '), local))
    print(f'   {len(rows)} lançamentos, {len(excl)} excluídas')
    for e in excl:
        print('   EXCLUÍDA:', e)
    flagged = []
    for t, o, dt, hh, ds, lc in rows:
        if '_' not in t and not re.fullmatch(r'\d{2}[A-Z]{2}\d{2}[A-Z]?', t):
            flagged.append((t, o, lc))
    for f in flagged: print('   CONFERIR TAG:', f)
    print(f'   OMs repetidas no dia:', sorted({o for t, o, *_ in rows if sum(1 for x in rows if x[1] == o) > 1}))
    if not rows:
        print('   (sem OMs: arquivo não gerado)'); continue
    out = openpyxl.Workbook(); w = out.active; w.title = 'Importacao'
    w.append(['TAG', 'OM', 'DATA', 'HORAS', 'DESCRICAO'])
    for t, o, dt, hh, ds, lc in rows:
        w.append([t, o, dt, hh if hh not in ('', None) else None, ds])
    for c, wd in zip('ABCDE', (16, 14, 12, 8, 60)):
        w.column_dimensions[c].width = wd
    fn = f'{OUT}/Importacao_{dia}_Semana{SEM}.xlsx'
    out.save(fn)
    print('   salvo:', fn, '| tags:', len({r[0] for r in rows}), '| HH total:', round(sum(r[3] or 0 for r in rows), 1))
