import os, re, glob

folder = r'c:\Users\Justin\OneDrive\Desktop\aerasamerepo-main'

# The correct static nav dropdown (same as shop.html - flat list, JS will replace it dynamically)
CORRECT_SHOP_DROPDOWN = '<div class="nav-dropdown"><a href="shop.html" class="dd" data-text="Shop">Shop</a><div class="dropdown-panel">\n<div class="dropdown-col"><p class="dropdown-heading">Hair &amp; Body Mists</p><a href="shop.html#mist" onclick="try{sessionStorage.setItem(\'aera-shop-filter\',\'mist\')}catch(e){}">No Fixed Plans</a><a href="shop.html#mist" onclick="try{sessionStorage.setItem(\'aera-shop-filter\',\'mist\')}catch(e){}">White Shirt</a><a href="shop.html#mist" onclick="try{sessionStorage.setItem(\'aera-shop-filter\',\'mist\')}catch(e){}">First Flowers</a><a href="shop.html#mist" onclick="try{sessionStorage.setItem(\'aera-shop-filter\',\'mist\')}catch(e){}">Open Windows</a><a href="shop.html#mist" onclick="try{sessionStorage.setItem(\'aera-shop-filter\',\'mist\')}catch(e){}">After Hours</a></div>\n<div class="dropdown-col"><p class="dropdown-heading">Soaps</p><a href="shop.html#soap" onclick="try{sessionStorage.setItem(\'aera-shop-filter\',\'soap\')}catch(e){}">Tea Tree Soap</a><a href="shop.html#soap" onclick="try{sessionStorage.setItem(\'aera-shop-filter\',\'soap\')}catch(e){}">Triple Whitening Soap</a></div>\n<div class="dropdown-col"><p class="dropdown-heading">Body Serum</p><a href="shop.html#serum" onclick="try{sessionStorage.setItem(\'aera-shop-filter\',\'serum\')}catch(e){}">Second Skin Body Serum</a></div>\n<div class="dropdown-col dropdown-featured"><p class="dropdown-heading">Featured</p><p class="dropdown-sub">New arrivals and bestsellers from AERA.</p><a href="shop.html" class="dropdown-cta">Shop All</a></div></div></div>'

# Files to fix and their current broken dropdown patterns
files_to_fix = {
    'about.html': None,
    'blog.html': None,
    'blog-post.html': None,
    'circle.html': None,
    'track-order.html': None,
    'index.html': None,
    'product.html': None,
}

# Pattern that matches any broken version of the shop dropdown
# (with accordion or messed up structure)
BROKEN_PATTERN = re.compile(
    r'<div class="nav-dropdown"><a href="shop\.html" class="dd" data-text="Shop">Shop</a><div class="dropdown-panel">.*?</div></div>(?=\s*\n<a href="about\.html"|<a href="about\.html")',
    re.DOTALL
)

for fname in files_to_fix:
    path = os.path.join(folder, fname)
    try:
        with open(path, 'r', encoding='utf-8') as f:
            content = f.read()
        enc = 'utf-8'
    except UnicodeDecodeError:
        with open(path, 'r', encoding='latin-1') as f:
            content = f.read()
        enc = 'latin-1'

    match = BROKEN_PATTERN.search(content)
    if match:
        content = content[:match.start()] + CORRECT_SHOP_DROPDOWN + content[match.end():]
        with open(path, 'w', encoding=enc) as f:
            f.write(content)
        print(f'Fixed: {fname}')
    else:
        print(f'Pattern not found: {fname}')
        # Try to show what's there
        idx = content.find('<div class="nav-dropdown"><a href="shop.html"')
        if idx != -1:
            print(f'  Found nav at {idx}: {content[idx:idx+120]}')
