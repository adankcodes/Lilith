import pandas as pd # type: ignore
import numpy as np
import matplotlib.pyplot as plt # type: ignore

def compute_skew(data):
    data = data.dropna()
    n = len(data)
    mean = sum(data) / n
    std = (sum((x - mean) ** 2 for x in data) / n) ** 0.5
    m3 = sum((x - mean) ** 3 for x in data) / n
    return m3 / (std ** 3)

# Q1a - read Name, Age, Profession, Salary with Name as index
df = pd.read_csv("C:\\Users\\Asus\\Downloads\\Employee_list.csv")
emp = df[['Name', 'Age', 'Profession', 'Salary']].set_index('Name')
emp

# Q1b - replace profession with codes
codes = {'Engineer': 0, 'Doctor': 1, 'Teacher': 2}
emp2 = emp.copy()
emp2['Profession'] = emp2['Profession'].map(codes)
emp2

# Q2a - read attainment.csv, ? = missing
att = pd.read_csv("C:\\Users\\Asus\\Downloads\\attainment.csv", na_values='?')
print(att.columns.tolist())
att.head()

# Q2b - rows with missing values
missing_rows = att[att.isna().any(axis=1)]
print(len(missing_rows))
missing_rows


# Q2c - missing value counts, drop cols > 50% missing
print(att.isna().sum().sum())
pct = att.isna().mean() * 100
print(pct)

drop_cols = pct[pct > 50].index.tolist()
print(drop_cols)

filtered = att.drop(columns=drop_cols)
filtered.to_csv("C:\\Users\\Asus\\Downloads\\filtered.csv", index=False)
filtered.head()

# Q2d - fill missing using mean/median depending on skew
final = filtered.copy()
cols = [c for c in final.select_dtypes(include='number').columns if c != 'Year']

for c in cols:
    if final[c].isna().sum() == 0:
        continue
    s = compute_skew(final[c])
    if abs(s) > 1:
        val = final[c].median()
    else:
        val = final[c].mean()
    print(c, s, val)
    final[c] = final[c].fillna(val)

final

# Q3a - add column names
cols = ['wine_class','Alcohol', 'Malic acid', 'Ash', 'Alcalinity of ash', 'Magnesium',
        'Total phenols', 'Flavanoids', 'Nonflavanoid phenols', 'Proanthocyanins',
        'Color intensity', 'Hue', 'OD280/OD315 of diluted wines', 'Proline']

wine = pd.read_csv("C:\\Users\\Asus\\Downloads\\wine.csv", header=None, names=cols)
wine.head()

# Q3b - min-max normalize alcohol
mn, mx = wine['Alcohol'].min(), wine['Alcohol'].max()
wine['Alcohol_norm'] = (wine['Alcohol'] - mn) / (mx - mn)
wine[['Alcohol', 'Alcohol_norm']].head()

# Q3c - check distribution
s = compute_skew(wine['Alcohol_norm'])
print(s)

plt.hist(wine['Alcohol_norm'], bins=15)
plt.title('Normalized Alcohol')
plt.show()

# Q3d - z-score normalize alcohol and malic acid
wine['Alcohol_z'] = (wine['Alcohol'] - wine['Alcohol'].mean()) / wine['Alcohol'].std()
wine['Malic_z'] = (wine['Malic acid'] - wine['Malic acid'].mean()) / wine['Malic acid'].std()
wine[['Alcohol_z', 'Malic_z']].head()

plt.plot(wine['Malic_z'])
plt.title('Malic Acid Z-score')
plt.show()